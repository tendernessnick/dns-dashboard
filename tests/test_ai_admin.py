"""智谱接入的本机回归。只使用合成密钥和模拟响应，不发请求、不碰线上额度。"""
import io
import json
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"云端问答"))
import 配置智谱 as admin


class ConfigTests(unittest.TestCase):
    def setUp(self):
        self.key=uuid4().hex
        self.model="glm-5.4"
        self.state={"DNS_BOARD_ENV":admin.ENV,"DNS_GLM_ENABLED":"0",
                    "DNS_GLM_MODEL":self.model,admin.FIELD:self.key}

    def test_errors_are_specific_and_safe(self):
        for status,code,expected,part in [
            (429,"1113",admin.NoCredit,"余额不足"),(429,1305,admin.SafeFailure,"访问量过大"),
            (429,"1302",admin.SafeFailure,"速率限制"),(401,1000,admin.SafeFailure,"鉴权失败"),
            (403,1220,admin.SafeFailure,"模型和项目权限")]:
            with self.subTest(code=code),patch.object(urllib.request,"build_opener") as op:
                raw={"error":{"code":code,"message":"private "+self.key}}
                op.return_value.open.side_effect=urllib.error.HTTPError(
                    admin.API,status,"test",{},io.BytesIO(json.dumps(raw).encode()))
                with self.assertRaises(expected) as e:admin.validate(self.key,self.model)
                self.assertIn(part,str(e.exception))
                self.assertNotIn(self.key,str(e.exception))
                self.assertEqual(op.return_value.open.call_count,1)

    def test_truncated_answer_does_not_activate(self):
        response={"choices":[{"message":{"content":"连接正常"},"finish_reason":"length"}]}
        with patch.object(admin,"request_json",return_value=response),patch.object(admin,"_write_configuration") as write:
            with self.assertRaises(admin.SafeFailure):admin.configure(self.model,self.key)
            write.assert_not_called()

    def test_status_does_not_echo_an_untrusted_model(self):
        for bad in [{"ready":True,"model":self.key},{"ready":"false","model":None},{"ready":False,"model":self.key}]:
            with patch.object(admin,"request_json",return_value={"v":1,"limit":100,**bad}):
                with self.assertRaises(admin.SafeFailure) as exc:admin.status()
                self.assertNotIn(self.key,str(exc.exception))

    def test_probe_has_no_board_data_and_no_automatic_retry(self):
        reply={"choices":[{"message":{"content":"连接正常"},"finish_reason":"stop"}]}
        with patch.object(admin,"request_json",return_value=reply) as api:
            admin.validate(self.key,self.model)
            api.assert_called_once()
            req=api.call_args.args[0]
            self.assertEqual(req.full_url,admin.API)
            self.assertNotIn(self.key,req.data.decode())
            payload=json.loads(req.data)
            self.assertEqual(payload["reasoning_effort"],"low")
            self.assertEqual(len(payload["messages"]),1)
            self.assertLess(len(payload["messages"][0]["content"]),60)

    def test_flash_max_on_probe_and_server_status(self):
        self.assertEqual(admin.MODELS[0],"glm-5.3-flash")
        reply={"choices":[{"message":{"content":"连接正常"},"finish_reason":"stop"}]}
        with patch.object(admin,"request_json",return_value=reply) as api:
            admin.validate(self.key,admin.FLASH)
            payload=json.loads(api.call_args.args[0].data)
            self.assertEqual(payload["model"],admin.FLASH)
            self.assertEqual(payload["reasoning_effort"],"max")
            self.assertEqual(payload["thinking"],{"type":"enabled","clear_thinking":False})
        state={"v":1,"limit":100,"ready":True,"model":admin.FLASH}
        for wrong in [None,"high","low"]:
            with patch.object(admin,"request_json",return_value={**state,"reasoning_effort":wrong}):
                with self.assertRaises(admin.SafeFailure):admin.status()
        with patch.object(admin,"request_json",return_value={**state,"reasoning_effort":"max"}):
            self.assertEqual(admin.status(),admin.FLASH)

    def test_only_credit_error_can_stage(self):
        with patch.object(admin,"_settings",return_value=self.state),patch.object(admin,"validate") as val,patch.object(admin,"_write_configuration") as write:
            val.side_effect=admin.SafeFailure("rate")
            with self.assertRaises(admin.SafeFailure):admin.stage_waiting(self.model,self.key)
            write.assert_not_called()
            val.side_effect=admin.NoCredit("1113")
            self.assertFalse(admin.stage_waiting(self.model,self.key))
            write.assert_called_once_with(self.model,self.key,False)

    def test_retry_does_not_replace_active_or_empty(self):
        for v in [dict(self.state,DNS_GLM_ENABLED="1"),{k:w for k,w in self.state.items() if k!=admin.FIELD}]:
            with patch.object(admin,"_settings",return_value=v),patch.object(admin,"validate") as val,patch.object(admin,"_write_configuration") as write:
                with self.assertRaises(admin.SafeFailure):admin.retry_staged()
                val.assert_not_called()
                write.assert_not_called()

    def test_staged_no_public_provider_or_secret(self):
        with patch.object(admin,"status",return_value=None),patch.object(admin,"_settings",return_value=self.state),patch.object(admin,"validate") as val:
            text=admin.admin_status()
            self.assertIn("尚未启用",text)
            self.assertNotIn(self.key,text)
            val.assert_not_called()

    def test_retry_fails_closed_and_never_switches_models(self):
        with patch.object(admin,"_settings",return_value=self.state),patch.object(admin,"validate",side_effect=admin.NoCredit("1113")) as val,patch.object(admin,"_write_configuration") as write:
            with self.assertRaises(admin.NoCredit):admin.retry_staged()
            val.assert_called_once_with(self.key,self.model)
            write.assert_not_called()

    def test_retry_activates_only_original_model_after_success(self):
        with patch.object(admin,"_settings",return_value=self.state),patch.object(admin,"validate") as val,patch.object(admin,"_write_configuration") as write:
            self.assertEqual(admin.retry_staged(),self.model)
            val.assert_called_once_with(self.key,self.model)
            write.assert_called_once_with(self.model,self.key,True)

    def test_replaced_key_invalidates_prior_test(self):
        fresh=dict(self.state)
        fresh[admin.FIELD]=uuid4().hex
        with patch.object(admin,"_settings",side_effect=[self.state,fresh]),patch.object(admin,"validate"),patch.object(admin,"_write_configuration") as write:
            with self.assertRaises(admin.SafeFailure):admin.retry_staged()
            write.assert_not_called()

    def test_no_secret_in_file_or_arguments_and_verify_after_write(self):
        def process(command,**kw):
            self.assertNotIn(self.key," ".join(command))
            config=Path(command[command.index("--config-file")+1]).read_text("utf-8")
            self.assertNotIn(self.key,config)
            self.assertIn("{{env.DNS_GLM_STANDARD_KEY}}",config)
            self.assertEqual(kw["env"][admin.FIELD],self.key)
            self.assertEqual(json.loads(config)["functions"][0]["envVariables"]["DNS_GLM_ENABLED"],"0")
            return SimpleNamespace(returncode=0,stdout=b"{}")
        with patch.object(admin,"cloud_cli",return_value=["dummy"]),patch.object(admin.subprocess,"run",side_effect=process),patch.object(admin.time,"sleep"),patch.object(admin,"status",return_value=None),patch.object(admin,"_settings",return_value=self.state) as read:
            admin._write_configuration(self.model,self.key,False)
            read.assert_called_once()

    def test_wrong_namespace_and_masked_keys_are_rejected(self):
        for wrong in ("Namespace","FunctionName","Status","mask"):
            v=dict(self.state)
            data={"Namespace":admin.ENV,"FunctionName":admin.NAME,"Status":"Active"}
            if wrong=="mask":v[admin.FIELD]="***"
            else:data[wrong]="invalid"
            data["Environment"]={"Variables":[{"Key":k,"Value":x} for k,x in v.items()]}
            p=SimpleNamespace(returncode=0,stdout=json.dumps({"data":data}).encode())
            with patch.object(admin,"cloud_cli",return_value=["dummy"]),patch.object(admin.subprocess,"run",return_value=p):
                with self.assertRaises(admin.SafeFailure):admin._settings()


if __name__=="__main__":unittest.main()

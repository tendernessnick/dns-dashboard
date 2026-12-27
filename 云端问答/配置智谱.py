# -*- coding: utf-8 -*-
"""本机管理窗口。填入智谱标准 API 的 Key，运行时通过子进程环境替换配置占位符。"""
from __future__ import annotations
import json, os, re, secrets, shutil, subprocess, sys, tempfile, threading, time, urllib.request, urllib.error
from pathlib import Path

HERE=Path(__file__).resolve().parent
ENV="nick-cloudbase-d9gkay1fica10168c"
NAME="dns-board-chat"
PANEL="https://dns-dashboard-"+ENV+".webapps.tcloudbase.com"
URL="https://"+ENV+"-1477032709.ap-shanghai.app.tcloudbase.com/dns-board-chat-v1"
API="https://open.bigmodel.cn/api/paas/v4/chat/completions"
MODELS=("glm-5.4","glm-5.3","glm-5.3-flash","glm-5.3-flashx","glm-4.7-flash")
FIELD="DNS_GLM_STANDARD_KEY"

class SafeFailure(Exception):
    """只允许向用户展示这里定义的固定错误，绝不打印供应商正文、密钥或 CLI 输出。"""

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def cloud_cli():
    node=shutil.which("node")
    if not node:raise SafeFailure("本机缺少 Node.js，无法运行管理程序。")
    candidates=[]
    if os.environ.get("APPDATA"):
        candidates.append(Path(os.environ["APPDATA"])/"npm/node_modules/@cloudbase/cli/dist/standalone/cli.js")
    if os.environ.get("LOCALAPPDATA"):
        base=Path(os.environ["LOCALAPPDATA"])/"npm-cache/_npx"
        candidates.extend(sorted(base.glob("*/node_modules/@cloudbase/cli/dist/standalone/cli.js"),
                                 key=lambda x:x.stat().st_mtime,reverse=True))
    for path in candidates:
        if path.is_file():return [node,str(path)]
    raise SafeFailure("未找到本机 CloudBase CLI。请先安装并登录 CloudBase。")

def request_json(req,timeout):
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=timeout) as resp:
            if resp.status!=200:raise SafeFailure("服务暂不可用。")
            return json.loads(resp.read(240000))
    except urllib.error.HTTPError as exc:
        if exc.code in (400,401,403,429):raise SafeFailure("服务拒绝调用。请核对标准 API 的密钥、模型权限和余额，勿使用编程套餐专用密钥。") from None
        raise SafeFailure("远端服务返回异常，请稍后重试。") from None
    except (OSError,ValueError):raise SafeFailure("连接超时或服务未返回有效结果。请稍后重试。") from None

def status():
    data=request_json(urllib.request.Request(URL,headers={"Origin":PANEL,"Cache-Control":"no-store"}),12)
    if data.get("v")!=1 or data.get("limit")!=100:raise SafeFailure("返回的不是已验证的看板服务。")
    return data.get("model") if data.get("ready") else None

def validate(key,model):
    if model not in MODELS or not re.fullmatch(r"[A-Za-z0-9._-]{20,240}",key):
        raise SafeFailure("请核对标准 API 密钥的格式和所选模型。")
    body={"model":model,"messages":[{"role":"user","content":"仅作服务连通性检查。请只回复四个汉字：连接正常"}],
          "max_tokens":640,"stream":False}
    data=request_json(urllib.request.Request(API,json.dumps(body,ensure_ascii=False).encode("utf-8"),
        {"Authorization":"Bearer "+key,"Content-Type":"application/json"}),60)
    if not any("连接正常" in (x.get("message",{}).get("content") or "") for x in data.get("choices",[])):
        raise SafeFailure("模型没有完成连通性检查。请确认模型权限与账户状态。")

def configure(model=None,key=None):
    if key is not None:
        if not model:raise SafeFailure("请选择模型。")
        validate(key,model)
    command=cloud_cli()
    template=json.loads((HERE/"cloudbaserc.json").read_text("utf-8-sig"))
    if template.get("envId")!=ENV or [x.get("name") for x in template.get("functions",[])]!=[NAME]:
        raise SafeFailure("云环境或目标函数不匹配，已取消。")
    # 配置文件只有公开设置与模板符号。子进程环境才包含密钥，不通过命令行参数传递。
    variables={"DNS_BOARD_ENV":ENV,"DNS_GLM_MODEL":model or MODELS[0],
               "DNS_GLM_ENABLED":"1" if key else "0","DNS_PEER_SALT":"{{env.DNS_PEER_SALT}}"}
    child=dict(os.environ)
    child.pop(FIELD,None)
    child.update(CI="1",NO_COLOR="1",DNS_PEER_SALT=secrets.token_hex(32))
    if key:
        child[FIELD]=key
        variables[FIELD]="{{env."+FIELD+"}}"
    template["functions"][0]["envVariables"]=variables
    template["functionRoot"]=str(HERE)
    try:
        with tempfile.TemporaryDirectory(prefix="dns-board-settings-") as tmp:
            cfg=Path(tmp)/"cloudbaserc.json"
            cfg.write_text(json.dumps(template,ensure_ascii=False),encoding="utf8")
            p=subprocess.run([*command,"config","update","fn",NAME,"-e",ENV,"--config-file",str(cfg),"--yes","--json"],
                             env=child,cwd=tmp,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                             timeout=110,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
            if p.returncode or b'"error":' in p.stdout:
                raise SafeFailure("未能更新云端配置，请核实 CloudBase CLI 已登录且有本看板的函数管理权限。")
    except (OSError,subprocess.SubprocessError):raise SafeFailure("云端配置更新未完成。请检查登录状态及网络。") from None
    finally:
        child.pop(FIELD,None)
    for _ in range(12):
        time.sleep(2)
        try:
            if status()==model:return
        except SafeFailure:pass
    raise SafeFailure("配置已提交，暂未核实服务状态。请稍后点击“检查状态”。")

def gui():
    import tkinter as tk
    from tkinter import ttk
    root=tk.Tk()
    root.title("DNS 看板 · 管理智谱对话")
    root.resizable(False,False)
    pad=ttk.Frame(root,padding=(24,22));pad.grid()
    style=ttk.Style()
    style.configure(".",font=("Microsoft YaHei UI",10))
    ttk.Label(pad,text="配置看板 AI 对话",font=("Microsoft YaHei UI",16,"bold")).grid(row=0,column=0,columnspan=3,sticky="w")
    ttk.Label(pad,text="仅用于智谱标准 API，模型费用由智谱另计。请勿使用 Coding Plan 专用密钥。\n启用后访客可提问，五个部门合计每天 100 轮。",justify="left").grid(row=1,column=0,columnspan=3,sticky="w",pady=(8,16))
    ttk.Label(pad,text="模型").grid(row=2,column=0,sticky="w")
    choice=ttk.Combobox(pad,values=MODELS,state="readonly",width=36);choice.current(0);choice.grid(row=2,column=1,columnspan=2,sticky="ew")
    ttk.Label(pad,text="标准 API Key").grid(row=3,column=0,sticky="w",pady=13,padx=(0,16))
    field=ttk.Entry(pad,show="•",width=46);field.grid(row=3,column=1,columnspan=2,sticky="ew")
    msg=tk.StringVar(value="验证会向智谱发送一条不含业务资料的短问题，并消耗少量额度。\n验证成功后仅更新看板云函数，不保存本地明文。")
    ttk.Label(pad,textvariable=msg,wraplength=505,justify="left",foreground="#265d54").grid(row=4,columnspan=3,sticky="w",pady=(0,16))
    controls=ttk.Frame(pad);controls.grid(row=5,columnspan=3,sticky="ew")
    buttons=[]
    def start(action):
        model=choice.get();key=field.get().strip();field.delete(0,tk.END)
        if action=="on" and not key: msg.set("请在密码框内输入智谱标准 API Key。");return
        for b in buttons:b.configure(state="disabled")
        field.configure(state="disabled")
        msg.set("正在核对服务状态…" if action=="check" else "正在处理，请稍候。密钥不会显示在窗口或日志中。")
        def done(t):
            msg.set(t)
            for b in buttons:b.configure(state="normal")
            field.configure(state="normal");field.focus_set()
        def worker():
            try:
                if action=="on":configure(model,key); t="已启用 "+model+"。请在看板中打开「AI 问看板」→「AI 对话」。"
                elif action=="off":configure();t="模型已停用，标准 API 密钥已从本函数配置中移除。"
                else:
                    m=status();t="当前模型为 "+m if m else "尚未启用付费模型，独立查数和联网查证可用。"
            except SafeFailure as err:t=str(err)
            except Exception:t="检测未完成，请检查网络与云端配置。未显示任何凭据。"
            root.after(0,done,t)
        threading.Thread(target=worker,daemon=True).start()
    for a,label in [("check","检查状态"),("off","停用并移除密钥"),("on","验证并启用")]:
        b=ttk.Button(controls,text=label,command=lambda a=a:start(a));b.pack(side="left",padx=(0,10));buttons.append(b)
    root.update_idletasks()
    root.geometry("+%d+%d"%((root.winfo_screenwidth()-root.winfo_width())//2,(root.winfo_screenheight()-root.winfo_height())//2))
    field.focus_set();root.mainloop()

if __name__=="__main__":
    try:
        if len(sys.argv)==1:gui()
        elif sys.argv[1:]==["--status"]:print(status() or "未启用")
        elif sys.argv[1:]==["--off"]:configure();print("模型已停用")
        elif sys.argv[1:]==["--from-env"]:
            configure(os.environ.get("DNS_GLM_MODEL",MODELS[0]),os.environ.get(FIELD,"").strip());print("已验证并启用")
        else:raise SafeFailure("仅支持打开窗口或使用 --status、--off、--from-env。不接受明文密钥参数。")
    except SafeFailure as e:print(str(e),file=sys.stderr);sys.exit(1)
    except Exception:print("配置过程未完成，请检查运行环境和服务状态。",file=sys.stderr);sys.exit(1)

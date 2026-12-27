"""只读看板对话的聚合用量，按最近 7 天输出。不会读取函数环境或某一轮的内容。"""
import json, subprocess, sys, os, tempfile, re, time
from 配置智谱 import cloud_cli, ENV, SafeFailure

QUERY="""WITH days AS (
 SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date-i)::date as d
 FROM generate_series(0,6) t(i))
 SELECT days.d AS day, count(x.ticket) AS n,
 count(x.ticket) FILTER (WHERE input_tokens+output_tokens>0) AS measured,
 count(x.ticket) FILTER (WHERE state='unavailable' OR state='pending') AS uncertain,
 count(x.ticket) FILTER (WHERE state='withheld') AS withheld,
 coalesce(sum(input_tokens),0) AS tokens_in,coalesce(sum(output_tokens),0) AS tokens_out,
 coalesce(sum(elapsed_ms),0) AS elapsed_ms,coalesce(sum(external_count),0) AS external_hits
 FROM days LEFT JOIN dns_board_ai.turns x ON x.day=days.d
 GROUP BY days.d ORDER BY days.d DESC"""
def load_days():
    env={k:v for k,v in os.environ.items() if not (k.startswith("DNS_GLM_") or k=="DNS_PEER_SALT")}
    env.update(CI="1",NO_COLOR="1")
    with tempfile.TemporaryDirectory(prefix="dns-board-readonly-") as tmp:
        for attempt in range(2):
            try:
                r=subprocess.run([*cloud_cli(),"db","execute","-e",ENV,"--sql",QUERY,"--json"],env=env,
                                 stdout=subprocess.PIPE,stderr=subprocess.PIPE,stdin=subprocess.DEVNULL,
                                 cwd=tmp,timeout=40,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
                if not r.returncode:break
            except subprocess.TimeoutExpired:
                if attempt:raise
            if not attempt:time.sleep(1.5)
    if r.returncode:raise SafeFailure("未取得用量。请确认本机已登录 CloudBase 且具有该环境的只读权限。")
    rows=json.loads(r.stdout.decode("utf-8-sig"))["data"]["Rows"]
    stats=[]
    for item in rows:
        row=json.loads(item) if isinstance(item,str) else item
        if len(row)!=9 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",row[0]):raise ValueError()
        values=[int(v) for v in row[1:]]
        if any(v<0 for v in values):raise ValueError()
        stats.append([row[0],*values])
    if len(stats)!=7:raise ValueError()
    return stats

def report(rows):
    print("DNS 看板问答  |  近七天用量（北京时间）")
    print("今日已受理 "+str(rows[0][1])+" / 100 轮，剩余 "+str(max(0,100-rows[0][1]))+" 轮。")
    print("每日零点重置，联网查证与模型解读合计。")
    print()
    print("日期          轮数  有用量回执  待核  未展示  外部条目  输入 token  输出 token  已计时计算点")
    for date,n,measured,uncertain,withheld,ti,to,ms,external in rows:
        print(f"{date}    {n:4d}       {measured:5d}  {uncertain:4d}   {withheld:5d}   {external:7d}  {ti:10,d}  {to:10,d}       {ms/1000*.25*.11108:6.2f}")
    _,n,measured,uncertain,withheld,ti,to,ms,external=rows[0]
    print()
    print(f"今日已记录执行时间 {ms/1000:.2f} 秒。仅按已计时时段折算，约 {ms/1000*.25*.11108:.2f} 个计算资源点。")
    print("此处不含函数初始化、状态查询、部分限流请求、网关、数据库、日志和出站流量。")
    print("按今日已返回的 token 数试算，假设全部使用同一型号，不计缓存折扣")
    for m,ip,op in (("GLM-5.4 / 5.3",8,28),("GLM-5.3-FlashX",2,7),("GLM-5.3-Flash",.8,2.8),("GLM-4.7-Flash",0,0)):
        print(f"  {m:<18}  ¥{(ti*ip+to*op)/1000000:.4f}")
    print()
    print("有用量回执表示接口返回 token 数。待核包含处理中或连接异常的请求。")
    print("未展示指解读未通过检查，仍可能产生模型费用。用量以两家平台账单为准。")

if __name__=="__main__":
    try:report(load_days())
    except SafeFailure as e:print(str(e),file=sys.stderr);sys.exit(1)
    except Exception:print("无法读取完整的七天汇总，未显示不完整的统计结果。",file=sys.stderr);sys.exit(1)

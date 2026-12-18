"""手机新品栏目准入条件。采集和重建共用，旧稿仍保留在本地。"""
import re


_DEVICE = re.compile(
    r'手机|折叠屏|卷轴屏|直板机|折叠机|新机|旗舰机|'
    r'iphone\s*(?:\d|air|fold|duo|se)|galaxy\s*(?:[asz]\s*\d|z\s*(?:fold|flip))|'
    r'(?:小米|红米|红魔|redmi|一加|真我|oppo|vivo|iqoo|realme|荣耀|华为|魅族|中兴|努比亚|pixel)'
    r'\s*(?:(?:mate|pura|magic|nova|find|reno|note|neo|ace|系列|[xskrvyctz])\s*){0,2}\d+',
    re.I,
)
_LAUNCH = re.compile(
    r'发布|上市|亮相|开售|首发|预售|开卖|官宣|推出|首销|发布会|定档|预热|新机|'
    r'曝光|入网|搭载|配备|酝酿|渲染图|外观|在售|新配色|新版本|上架|销量突破|售价|配置',
    re.I,
)
_UNRELATED = re.compile(
    r'维修|召回|关店|闭店|旗舰店|漏洞|黑客|补丁|系统更新|壁纸|模拟器|'
    r'游戏上线|(?:应用|软件|App)\s*上架|手机壳|手机支架|充电宝|键盘|机器人|'
    r'电视|净烟机|加湿器|汽车|产量|出货量|市场份额|全球手机市场|耳机|电动车',
    re.I,
)


def is_phone_launch(title):
    text = str(title or '').strip()
    return bool(_DEVICE.search(text) and _LAUNCH.search(text) and not _UNRELATED.search(text))


def launch_label(title):
    if re.search(r'消息称|传闻|曝光|爆料|渲染图|酝酿|预计|有望|疑似|或将', str(title or '')):
        return '新品线索 · 待确认'
    return '新品动态'

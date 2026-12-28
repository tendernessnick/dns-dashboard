"""从两份已核验的绿联技术岗工作簿重建人力页专用历史摘要。默认只核对。"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / '同业招聘信息搜集/绿联科技/清洗结果'
OUTPUT = ROOT / '看板/经营分析/资料/BOSS历史岗位.json'
SHEETS = (
    ('2026-11-26', 'v3', '9bcf5609aa72704cae5feb34e75dc887622371ab156db54f84eea77a1ab97f14'),
    ('2026-11-29', 'v3IAB_r2', '2b2ffc6f53c7e767e0c094cf3b0e58f7d9e371f990c7175833c3f36bf76f1727'),
)
# 针对已核验的 Q 列分别摘编职责与要求。工作簿变化时须重新复核，不按同名向新批次回填。
DIGESTS = {
    '资深数据分析师': ('分析跨境独立站的流量来源、用户行为和转化率，评估各市场的品牌表现。', '至少 3 年电商数据分析经验，熟悉平台规则、数据获取和数字营销分析工具。'),
    '硬件项目经理（键鼠/网通）': ('带队开发键鼠或网通产品，协调外部资源，跟踪进度、成本与质量风险。', '至少 5 年项目管理经验，熟悉消费电子设计和制造，优先考虑键鼠项目经验。'),
    '硬件项目经理（TWS耳机）': ('从上市计划倒排 TWS 耳机项目进度，持续管理成本、质量和延期风险。', '至少 5 年 TWS 耳机项目管理经验，能独立统筹品牌客户项目，有工厂项目经验优先。'),
    '嵌入式软件工程师（HomeKit方向）': ('开发 HomeKit 摄像头接入、配网和设备升级功能，负责联调及认证交付。', '至少 3 年 C/C++ 嵌入式或物联网开发经验，熟悉 HAP 服务模型及认证测试。'),
    '硬件测试工程师（安防产品）': ('测试安防摄像头的底噪、频响和失真等指标，定位音频硬件与声学结构缺陷。', '正文要求至少 4 年硬件测试经验，能使用音频分析仪，有摄像头或智能门铃量产经验优先。'),
    'Android开发工程师': ('开发和优化 Android 客户端，改善应用性能、稳定性与可扩展性。', '至少 5 年 Android 经验，熟悉 Kotlin、Java 和 Jetpack，有 Flutter 开发经验。'),
    '硬件项目经理（键鼠类）': ('统筹硬件、固件及驱动交付，协调测试和供应链团队，跟进从工程验证到量产的各阶段。', '至少 5 年智能硬件项目管理经验，完整主导过至少两款量产产品，键鼠经验优先。'),
    '电子工程师（耳机）': ('评估耳机硬件方案、选择器件，参与原理图设计、PCB 评审与整机堆叠。', '至少 3 年耳机开发经验，熟悉多层板设计及底噪、功耗和蓝牙抗干扰优化。'),
    'APP测试（智能硬件）': ('负责物联网应用全流程测试，重点覆盖配网、设备控制、状态同步、升级及弱网重连。', '至少 5 年移动端应用测试经验，熟悉硬件通信协议和智能设备联调。'),
    '云平台运维工程师（云网络与云安全方向）': ('规划云上安全体系，负责云网络架构、访问策略与容器安全运维。', '至少 6 年云运维或云安全经验，熟悉公有云安全产品及生产集群加固。'),
    '云平台运维开发工程师': ('建设云网络、主机、容器、应用与数据安全防护体系，维护访问策略。', '至少 6 年云运维或云安全经验，熟悉主流公有云及容器集群安全管理。'),
    '电子Layout主管/资深Layout工程师': ('统筹 PCB 布局布线团队，制定规范，评审信号完整性、可靠性与电磁兼容性。', '至少 5 年 PCB 布局经验和 2 年团队管理经验，熟悉多层板与生产工艺。'),
    '高级嵌入式开发工程师（AI应用）': ('在算力卡上集成语言和视觉模型，开发检索增强问答、多模态理解及智能体应用。', '至少 5 年后端或 AI 开发经验，熟悉 Python、C/C++、LangChain 和模型应用开发。'),
    '资深软件工程师（音视频类）': ('设计音视频固件架构，完成需求分析、单板调试、功能开发及维护。', '至少 5 年嵌入式开发经验，含 2 年以上影音或消费电子固件经验，掌握 C 和 RTOS。'),
    '算法测试（CV/语音）': ('针对安防场景开展视觉与语音算法测试，覆盖识别、检测和行为分析。', '视觉方向要求至少 3 年算法测试和 1 年安防经验，熟悉 Python、C++ 和图像处理。'),
    '系统安全工程师': ('参与云端产品需求评审、风险建模和安全测试，推动开发流程中的风险整改。', '要求相关安全测试经验，掌握 Go 或 Java，具备代码审计能力者优先。'),
    '软件项目经理（AIoT方向）': ('管理应用从需求调研到上线迭代的全过程，协调评审、资源分配和交付风险。', '至少 5 年应用项目管理经验，熟悉敏捷和瀑布开发，有智能硬件应用经验优先。'),
    'IoT开发工程师': ('建设跨芯片物联网设备端 SDK，适配 Linux 网络和业务接口，支持网关逻辑移植。', '至少 5 年软件开发经验，掌握 C/C++、Linux 和网络编程，网关项目经验优先。'),
    '资深自动化测试': ('设计智能家居应用、云端接口和设备通信的自动化测试框架，覆盖配网和远程控制。', '正文要求至少 3 年测试开发经验，熟练使用 Python 或 Java，掌握自动化测试和持续集成工具。'),
    '资深结构工程师-移动电源': ('制定移动电源结构方案并评估成本与风险，输出装配图、零件图、物料清单和失效分析。', '至少 8 年结构设计经验，熟悉移动电源、模具结构、表面处理及二维和三维设计软件。'),
    '电源研发工程师': ('确定电气规格，评审硬件可行性、PCB 堆叠、结构适配、可靠性与物料成本。', '至少 5 年无线充或移动电源研发经验，有大功率和磁吸充电宝开发经历，熟悉充电协议。'),
    'BMS软件工程师（移动电源）': ('拆解电池管理软件需求，制定方案并参与器件选型和电路评审，配合测试与量产。', '至少 3 年嵌入式经验和 2 年 BMS 量产经验，熟悉 MCU、锂电采样和电量估算。'),
    '端侧部署与集成（AI推理优化方向）': ('将训练好的模型部署到终端，完成格式转换、算子优化、推理引擎集成和资源调优。', '熟悉模型导出与推理流程，具备 C++ 和 Python 能力，移动端或嵌入式开发经验优先。'),
    '资深android开发工程师': ('开发 Android 客户端并优化性能、稳定性与可扩展性。', '至少 5 年 Android 开发经验，掌握 Kotlin、Java 和 Jetpack，具备跨平台开发经验。'),
    'erp开发工程师（企业内部自研系统）': ('维护现有企业系统和新建 Java 服务，处理供应链订单、库存等业务。', '至少 5 年 ERP 系统开发经验，熟悉 .NET 和 Java，仓储或订单系统经验优先。'),
    '软件开发工程师（Macos）': ('为扩展坞和移动存储等外设开发 macOS 管理工具，支持显示管理和固件升级。', '至少 3 年桌面应用开发经验，熟悉 Swift 或 Objective-C、Xcode 与 AppKit。'),
    '电子研发主管（USB摄像头）': ('管理摄像头电子研发团队，评审硬件方案和 PCB，负责图像传感器选型与画质优化。', '至少 8 年硬件开发经验，要求研发团队管理和小组带队经验。'),
    '嵌入式软件工程师（USB摄像头）': ('开发摄像头固件，配合画质、兼容性与认证测试，跟进量产和售后问题。', '至少 5 年嵌入式软件经验，熟悉 Linux、C/C++ 与系统调优。'),
    '测试主管': ('带领测试团队，完善测试流程、自动化方案与人才培养机制，协调跨部门问题。', '至少 8 年行业测试经验和 5 年测试主管经验，熟悉智能硬件测试和 Python 或 Java。'),
    '测试开发工程师（AI 自动化方向）': ('用 AI 辅助设计测试用例，验证电商订单、支付与库存数据的一致性。', '至少 5 年软件测试经验，熟悉 Python 和自动化框架，能审查并修正 AI 生成的用例。'),
    '软件项目经理': ('制定项目计划、调配任务并跟踪风险，协调团队完成软件交付。', '熟悉敏捷开发和项目管理工具，能够评估技术方案并用项目数据支持决策。'),
}


def read_batch(day, suffix, digest, seen):
    path = FOLDER / f'绿联科技_技术_页1-2_{suffix}.xlsx'
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError('原件有变，请复核 JD 摘编')
    book = load_workbook(path, read_only=True, data_only=True)
    try:
        stamp = dict((r[0], r[1]) for r in book.worksheets[2].values)['采集时间']
        rows = list(book['岗位明细'].values)[1:]
    finally:
        book.close()
    if str(stamp)[:10] != day or len(rows) != 30:
        raise ValueError('采集日期或窗口大小不匹配')
    result, links = [], set()
    for r in rows:
        u = urlsplit(r[15])
        if (u.scheme != 'https' or u.netloc != 'www.zhipin.com' or
                not u.path.startswith('/job_detail/') or u.path in links or r[1] != '技术'):
            raise ValueError('来源或窗口内链接异常')
        links.add(u.path)
        if '实习' in r[2]:
            continue
        if r[14] != '页面未显示' or not r[16] or r[4:6] != ('深圳市', '龙华区'):
            raise ValueError('发布日期、工作地点或 JD 有变化')
        duties, needs = DIGESTS[r[2]]
        benefits = []
        if '住房补贴（200元/月）' in r[16]:
            benefits.append('住房补贴 200 元/月')
        if '办公补贴（100元/月）' in r[16]:
            benefits.append('办公补贴 100 元/月')
        if '年终奖' in r[16]:
            benefits.append('年终奖，金额未披露')
        if '一年2次调薪机会' in r[16]:
            benefits.append('每年两次调薪机会')
        result.append(dict(row=r[0], title=r[2], pay=r[9], experience=r[10], education=r[11],
                           duties=duties, needs=needs, benefits=benefits,
                           firstInWindow=u.path not in seen if seen else None))
    return dict(day=day, observed=len(rows), entries=result), links


def build():
    result = dict(schema=1, platform='boss', company='绿联科技', location='深圳市龙华区',
                  scope='技术板块第 1–2 页', batches=[])
    seen = set()
    for fields in SHEETS:
        group, seen = read_batch(*fields, seen)
        result['batches'].append(group)
    return json.dumps(result, ensure_ascii=False, indent=2) + '\n'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='更新独立的脱敏资料文件')
    args = parser.parse_args()
    content = build()
    if args.write:
        OUTPUT.write_text(content, encoding='utf-8', newline='\n')
    if content != OUTPUT.read_text(encoding='utf-8'):
        raise SystemExit('已保存的历史摘要与原件复核结果不一致')
    print('历史批次复核通过', [(r['day'], len(r['entries'])) for r in json.loads(content)['batches']])

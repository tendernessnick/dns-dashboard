"""模块编号与数据键的单一映射。导入本模块不读取文件，不启动采集。"""
import csv
import re
from functools import lru_cache
from pathlib import Path


CATALOG = Path(__file__).resolve().parents[1] / '模块编号映射.csv'
COLLECTOR_RE = re.compile(r'^collect_(M\d{3})_P(\d+[a-z]?)_.+\.py$')


class Catalog:
    def __init__(self, rows):
        self.cards = {}
        self.aliases = {}
        self.by_number = {}
        self.by_pid = {}
        for row in rows:
            number, mid, old = row['模块编号'], row['模块ID'], row['旧模块ID']
            pids = row['数据键'].split()
            kind, reserved = row['用途'], row['旧预留编号']
            if not re.fullmatch(r'M\d{3}', number) or number == 'M000' or number in self.by_number:
                raise ValueError(f'模块编号无效或重复 {number}')
            if not row['模块名称'].strip() or kind not in ('看板', '专题', '规划', '仅数据'):
                raise ValueError(f'{number} 缺少模块名称或用途')
            if len(pids) != len(set(pids)) or any(not re.fullmatch(r'P[1-9]\d*', p) for p in pids):
                raise ValueError(f'{number} 数据键重复或格式错误')
            if kind in ('规划', '专题'):
                if pids or (reserved and not re.fullmatch(r'P[1-9]\d*', reserved)) or (
                        old and (not reserved or not old.startswith(reserved[1:] + '_'))):
                    raise ValueError(f'{number} 规划或专题不得分配采集数据键，原预留编号必须匹配')
            elif not pids or reserved:
                raise ValueError(f'{number} 数据键缺失或误用预留编号')
            if kind == '仅数据':
                if mid or old or len(pids) != 1:
                    raise ValueError(f'{number} 后台数据不可伪造卡片')
            else:
                if (not mid.startswith(number + '_') or not mid[5:].strip() or mid in self.cards
                        or (old and (old in self.aliases or not re.fullmatch(r'[1-9]\d*_.+', old)))):
                    raise ValueError(f'{number} 模块 ID 或旧 ID 无效、重复')
                self.cards[mid] = row
                if old:
                    self.aliases[old] = mid
            self.by_number[number] = tuple(pids)
            for pid in pids:
                self.by_pid.setdefault(pid, []).append(number)

    def dataset_name(self, name):
        """CSV 仍含原始 P 键。共享数据按首次登记模块归档，绝不复制为多份。"""
        match = re.fullmatch(r'[^/\\*]+-P(\d+)-[^/\\*]+\.csv', name)
        if not match or re.match(r'M\d+-', name):
            raise ValueError(f'数据表名不合法 {name}')
        pid = 'P' + str(int(match[1]))
        if pid not in self.by_pid:
            raise ValueError(f'数据表没有对应模块 {pid}')
        return self.by_pid[pid][0] + '-' + name

    def targets(self, key):
        """兼容短 M 号，拒绝无法解析的目标，特别是绝不将空规划解析成全量更新。"""
        if not isinstance(key, str) or not re.fullmatch(r'[Mm]\d{1,3}', key):
            raise ValueError(f'无效模块编号 {key}')
        number = f'M{int(key[1:]):03d}'
        if not self.by_number.get(number):
            raise ValueError(f'{key} 没有绑定可采集的数据键')
        return self.by_number[number]

    def check_cards(self, cards, dependencies, registry):
        if set(cards) != set(self.cards) or set(self.by_pid) != set(registry):
            raise ValueError('编号映射与模块文件或注册表范围不一致')
        for mid, conf in cards.items():
            row = self.cards[mid]
            if (conf['模块编号'] != row['模块编号'] or set(dependencies[mid]) != set(row['数据键'].split())
                    or row['用途'] != {'planned':'规划', 'topic':'专题'}.get(conf.get('类型'), '看板')
                    or conf.get('预留编号', '') != row['旧预留编号']
                    or conf.get('面板', '') != row['所属公司']
                    or (conf.get('卡名') or mid.split('_', 1)[1]) != row['模块名称']):
                raise ValueError(f'{mid} 的配置与模块编号映射不一致')


@lru_cache(maxsize=1)
def catalog():
    with CATALOG.open(encoding='utf-8-sig', newline='') as stream:
        return Catalog(csv.DictReader(stream, strict=True))

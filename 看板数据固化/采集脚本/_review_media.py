# -*- coding: utf-8 -*-
"""图文采集和离线出图共用的原图校验。只读取元数据声明的同篇照片。"""
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory


def inspect_photo(path):
    """从实际内容获取方向、尺寸、格式和指纹，区分待核对的小图和无法解码的响应。"""
    from PIL import Image

    try:
        with Image.open(path) as im:
            width, height = im.size
            if min(width, height) < 96 or max(width, height) < 240:
                return None, 'pending-review'  # 站点的 132×132 作者头像曾被当成产品图
            if width * height > 40_000_000:
                return None, 'load-error'
            if im.getexif().get(274) in (5, 6, 7, 8):
                width, height = height, width
            im.load()  # 后缀、HTTP 200 和文件头都不能证明图像能完整解码
            fmt = im.format
        with open(path, 'rb') as source:
            digest = hashlib.sha256()
            for block in iter(lambda: source.read(1024 * 1024), b''):
                digest.update(block)
        return (width, height, fmt, digest.hexdigest()), ''
    except (OSError, ValueError, SyntaxError, EOFError, Image.DecompressionBombError):
        return None, 'load-error'


def review_candidates(folder, names):
    """同篇内优先选适合卡面且像素充足的原图，同等条件沿用采编顺序。"""
    if not isinstance(names, list) or not names:
        return [], 'missing'
    candidates, state = [], 'load-error'
    folder = Path(folder).resolve()
    for name in names:
        if not isinstance(name, str) or not name or any(c in name for c in ('/', '\\', ':', '\x00')):
            continue
        path = folder / name
        if path.is_symlink() or not path.is_file():
            continue
        info, reason = inspect_photo(path)
        if not info:
            if reason == 'pending-review':
                state = reason
            continue
        width, height, _, digest = info
        # 宽屏横幅和竖长参数表可保留为后备，优先选同篇适合横向图框的照片。
        score = min(1, width / 640, height / 360) * min(1, width / height, 2.5 * height / width)
        candidates.append((score, path, digest))
    candidates.sort(key=lambda entry: entry[0], reverse=True)
    return [(path, digest) for _, path, digest in candidates], state


def download_photos(folder, urls, download, limit=2):
    """无效响应不占照片名额，候选文件经校验后再放入文章目录。"""
    photos, seen = [], set()
    extensions = {'JPEG': '.jpg', 'PNG': '.png', 'WEBP': '.webp', 'AVIF': '.avif', 'GIF': '.gif'}
    with TemporaryDirectory(dir=folder, prefix='.photo_') as work:
        for index, url in enumerate(urls):
            temp = Path(work) / str(index)
            if not download(url, str(temp)):
                continue
            info, _ = inspect_photo(temp)
            if not info or info[2] not in extensions or info[3] in seen:
                continue
            name = f'照片{len(photos) + 1}{extensions[info[2]]}'
            temp.replace(Path(folder) / name)
            photos.append(name)
            seen.add(info[3])
            if len(photos) == limit:
                break
    return photos

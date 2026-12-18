import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
with patch.object(sys, 'path', [str(ROOT / '看板数据固化' / '采集脚本'), str(ROOT / '看板'), *sys.path]):
    import _review_media as MEDIA
    from _amazon_common import product_image
    from 生成数据 import _Builder


class ReviewMediaTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.builder = _Builder.__new__(_Builder)
        self.builder.FIX = self.root
        self.builder.image_module = Image
        self.builder.write = True
        self.builder.review_metas = {}
        self.builder.media_prefix = '媒体'

    def test_omits_shared_photos_and_uses_only_current_article_backups(self):
        for n in range(4):
            folder = self.root / '图文数据' / '评测' / '20261218' / str(n)
            folder.mkdir(parents=True)
            photos = []
            if n < 2:
                Image.new('RGB', (1024, 600), '#ffffff').save(folder / '通用图.jpg')
                photos.append('通用图.jpg')
            if n == 1:
                Image.new('RGB', (800, 600), '#ff0000').save(folder / '产品图.jpg')
                photos.append('产品图.jpg')
            if n == 2:
                photos += ['../1/产品图.jpg', '损坏.jpg']
                (folder / '损坏.jpg').write_bytes(b'not_an_image')
            meta = {'产品名': f'文{n}', '原文链接': f'https://example.test/{n}', '照片': photos}
            (folder / '_meta.json').write_text(json.dumps(meta), encoding='utf-8')
        reviews = self.builder._scan_reviews('评测', pid='P90', media_root=self.root / '媒体')
        items = {item['name']: item for item in reviews['items']}
        self.assertEqual(items['文0']['imgState'], 'pending-review')
        self.assertEqual(items['文2']['imgState'], 'load-error')
        self.assertEqual(items['文3']['imgState'], 'missing')
        self.assertEqual(sum(bool(it['img']) for it in items.values()), 1)
        self.assertEqual(len(list((self.root / '媒体' / 'P90').iterdir())), 1)
        with Image.open(self.root / items['文1']['img']) as photo:
            self.assertEqual(photo.size, (800, 600))
            self.assertGreater(photo.getpixel((0, 0))[0], 240)
            self.assertLess(photo.getpixel((0, 0))[1], 15)

    def test_transparency_orientation_bounds_and_no_enlargement(self):
        path = self.root / '照片.png'
        exif = Image.Exif()
        exif[274] = 6
        Image.new('RGBA', (500, 300), (255, 0, 0, 0)).save(path, exif=exif)
        info, _ = MEDIA.inspect_photo(path)
        self.assertEqual(info[:2], (300, 500))
        img = self.builder._img_media(path, 'P90', info[3], self.root / '媒体')
        with Image.open(self.root / img) as photo:
            self.assertEqual(photo.size, (300, 500))
            self.assertEqual(photo.getpixel((0, 0)), (255, 255, 255))
        Image.effect_noise((2048, 1024), 64).save(path)
        changed, _ = MEDIA.inspect_photo(path)
        other = self.builder._img_media(path, 'P90', changed[3], self.root / '媒体')
        self.assertNotEqual(img, other)
        self.assertLessEqual((self.root / other).stat().st_size, 192 * 1024)
        with Image.open(self.root / other) as photo:
            self.assertLessEqual(photo.width, 1024)
            self.assertAlmostEqual(photo.width / photo.height, 2, places=2)

    def test_amazon_image_uses_existing_sizes_of_same_product(self):
        base = 'https://m.media-amazon.com/images/I/'
        small, medium, large = [base + f'abc123._AC_UL{w}_.jpg' for w in (160, 320, 600)]
        other = base + 'xyz._AC_UL300_.jpg'
        self.assertEqual(product_image(f'{small} {large} {other} {medium}'), medium)
        self.assertEqual(product_image(f'{small} {other}'), small)
        self.assertEqual(product_image(large), large)
        self.assertEqual(product_image(''), '')

    def test_review_candidates_skips_small_duplicate_avatar(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            Image.new('RGB', (132, 132), '#334455').save(folder / '照片1.jpg')
            Image.new('RGB', (1200, 800), '#f4f4f4').save(folder / '照片2.jpg')
            candidates, state = MEDIA.review_candidates(folder, ['照片1.jpg', '照片2.jpg'])
            self.assertEqual(state, 'pending-review')
            self.assertEqual(candidates[0][0].name, '照片2.jpg')

    def test_download_photos_rejects_html_and_keeps_valid_candidate(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)

            def download(url, path):
                if url == 'html':
                    Path(path).write_text('<html>404</html>', encoding='utf-8')
                else:
                    Image.new('RGB', (640, 360), '#ffffff').save(path, format='PNG')
                return True

            photos = MEDIA.download_photos(folder, ['html', 'valid', 'valid'], download, limit=2)
            self.assertEqual(photos, ['照片1.png'])
            self.assertTrue((folder / '照片1.png').is_file())
            self.assertFalse((folder / '照片2.png').exists())


if __name__ == '__main__':
    unittest.main()

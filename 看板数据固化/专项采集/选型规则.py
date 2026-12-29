"""覆盖具备具体物件或单位上下文的标题词例。所有标签表示标题文字线索，不代表认证、转化或检测结果。"""
import re,unicodedata
REVISION='2026-12-29.2'
FAMILIES={
 'hub':[
  ('多屏输出',r'(?<![a-z])(?:dual|triple|quad(?:ruple)?)\b(?:[\s-]+(?:4k|8k|hdmi|external|extended|hd|full|uhd|independent|1080p|multi|usb.c|dp|video)){0,3}[\s-]*(?:monitors?|displays?|screens?|pantallas?|écrans?|bildschirme?|schermi)\b|(?:^|[ ;,(])(?:2|3|4|two|three|double|doppio|doppia|zwei|drei|deux|trois|dos|tres)[ -]+(?:external |4k )?(?:monitors?|displays?|screens?|écrans?|bildschirme?|monitore|schermi|pantallas?)\b|(?:複数|デュアル|トリプル|2台|3台|2画面|3画面)(?:マルチ)?(?:モニタ|ディスプレイ|出力|表示)|(?:複数|2|3)画面(?:同時|拡張)'),
  ('高速接口',r'(?<![\d.])(?:10|20|40|80)\s*g(?:bps|bit/s|b/s|b[it]+ps|b[ps]s|bits/s)\b|(?<![a-z0-9])usb4(?:[.]0)?\b(?![\d.]|\s*(?:ports?|pin|in.1|fach|pol|met(?:er|re)))'),
  ('有线网络',r'(?<![a-z])ethernet\b|\brj[ -]?45\b|\blan[- ](?:port|anschluss|connection)\b|有線lan'),
  ('卡槽',r'\b(?:micro[- ]?sd|sdxc|sdhc)\b|\b(?:sd|tf)[/ &-]*(?:tf|sd|card|karten|reader|slot)\b|カードリーダー')],
 'cable':[
  ('编织外被',r'\bbraid(?:ed|ing)?\b|geflochten|tressé|intrecciat|trenzad|ナイロン編|編組'),
  ('高功率标示',r'(?<![\d.])(?:100|120|140|180|200|240)\s*w(?:att(?:s)?)?\b'),
  ('高速标示',r'(?<![a-z0-9])usb(?:\s*3\.[012]|4(?:\.0)?)\b(?![.]?\d|\s*(?:port|pin|pole|fach|in.1|meter|metre))|(?<![\d.])(?:5|10|20|40|80)\s*g(?:bps|bit/s|b/s|bits/s)\b|高速転送')],
 'charger':[
  ('氮化镓',r'(?<![a-z0-9])gan(?:\b|prime\b|ii+\b|[1-9]\b|pro\b)|氮化镓|窒化ガリウム'),
  ('多口',r'(?<![\w.])(?:2|3|4|5|6)[ -]?(?:ports?|porte|uscite|puertos?|ausgänge|anschlüsse)\b|(?<![\da-z])[2-6]ポート|(?<![a-z])(?:dual[ -]?ports?|multi[ -]?ports?)\b'),
  ('高功率标示',r'(?<![\d.])(?:100|120|130|140|150|160|180|200|240|300)\s*w(?:att(?:s)?)?\b')],
 'bank':[
  ('自带线',r'(?<![a-z])(?:built[ -]?in|integrated|incorporated|integriert[a-z]*|intégrée?|integrat[iaoe]|incorporad[oa])\b.{0,22}?(?:cables?|cords?|kabel|câbles?|cav[io])\b|\b(?:cables?|cords?|kabel|câbles?|cav[io])\b.{0,13}?(?:built[ -]?in|integrierten?|intégrée?|integrat[ioa]|incorporad[oa])\b|ケーブル.{0,3}内蔵|内蔵.{0,8}ケーブル'),
  ('磁吸',r'magsafe|(?<![a-z])magnet(?:ic|e|isch\w*)?\b|magnét|magnétic|磁気|マグネット'),
  ('容量标示 ≥ 20,000 mAh',r'(?<![\d.])(?:[2-9]\d|1\d\d)[,. ]?000\s*mah\b')],
 'audio':[
  ('降噪',r'(?<![a-z])anc(?![a-z])|\b(?:active |adaptive |hybrid )?noise[- ]cancell?(?:ing|ation)?\b|geräuschunterdr|réduction (?:active )?du bruit|cancelación (?:activa )?de ruido|cancellazione (?:attiva )?del rumore|ノイズキャンセリング'),
  ('开放或夹耳',r'\bopen[- ]?ear\b|\bear[- ]?clip\b|clip[- ]?on (?:open |wireless )?(?:earphones|earbuds|headphones)|\boffene (?:ohrhörer|kopfhörer)|oreille ouverte|conduzione ossea|オープンイヤー|イヤーカフ'),
  ('防水或防汗',r'\bip(?:[1-6]|x)[0-9]\b|\b(?:waterproof|sweatproof|water[- ]resistant)\b|wasserdicht|étanche|impermeabil|防水|防滴')],
 'tag':[
  ('可充电',r'\brechargeable\b|ricaricabil|recargabl|aufladbar|充電式'),
  ('卡片形态',r'\b(?:(?:wallet|geldb[öo]rsen|brieftaschen|tracker|tracking|locator|finder|smart[\s-]?track|smart[\s-]?tag|smarttag|air[\s\u2010-\u2015-]?tag|bluetooth|slim)[\s\u2010-\u2015-]+(?:(?:tracker|tracking|locator|finder|smart|gps)[\s\u2010-\u2015-]+)?(?:card|karte|carte|tarjeta|carta)|(?:card|credit[\s-]?card|card-shaped|wallet\s+card|karte|karten|carte|carta|tarjeta)[\s\u2010-\u2015-]+(?:tracker|tracking|locator|finder|tag|traceur|localisateur|localizzatore|localizador|format|size|air[\s-]?tag|di\s+tracciamento)|carte[\s-]+(?:de[\s-]+(?:localisation|suivi)|traceur|ultra[\s-]?fine|air[\s-]?tag)|carta[\s-]+(?:di[\s-]+tracciamento|tracker)|tarjeta[\s-]+(?:de[\s-]+)?(?:localiza\w*|seguimiento|rastreador)|chipolo[\s-]+card|surefind[\s-]+carte|clip\s*\d+\s*&\s*card\s*\d+|tile[\s-]+slim|finetrack[\s-]+slim|trackcard|smarttrack[\s-]+card|eufy[\s-]+(?:security[\s-]+)?smarttrack[\s-]+card|wallet[\s-]+(?:finder|tracker)|kartenfinder|im[\s-]+kartenformat|kreditkartenformat|karte\s+f[üu]r\s+geldbeutel|formato\s+(?:de\s+)?tarjeta|format\s+carte\s+de\s+cr[ée]dit)\b|紛失防止カード|トラッカー\s*カード|カード型|(?:エアタグ|air\s?tag)\s*カード'),
  ('双生态',r'(?<![a-z])(?:ios|android)\b')]
}
NEG=r'\b(?:only|not|no|without|non|neither|incompatible|exclusively|except|sans|nicht|nur|kein\w*|ohne|ausschliesslich|sauf|solo|soltanto|seulement|uniquement|esclusiv\w*|únicamente|sin|pas|uniquement|exclusiv\w*)\b|非対応|のみ対応|専用|対応不可|使えません'
ACCES=r'\b(?:carrying case|carry case|hard case|sleeve|protection case|protective case|silicone case|storage box|storage bag|silicone cover|cover for|protector for|case for|sacoche|étui pour|hülle für|funda para|custodia per)\b|収納ケース|保護ケース'
def evidence(signal,pattern,item):
 parts=[unicodedata.normalize('NFKC',item.get(k) or '').casefold() for k in ('title','sub_title')]
 whole=' '.join(parts)
 if re.search(ACCES,whole) and signal in ('容量标示 ≥ 20,000 mAh','卡片形态','自带线','防水或防汗','磁吸','开放或夹耳'):return
 if signal=='双生态':
  if re.search(NEG+r'|exclud|except|will not|lack of|n[o’\x27]est|n[o’\x27]a |unsupported|nicht kompatibel|unavailable|ausschließlich',whole):return
  a=re.search(r'\bios\b',whole);b=re.search(r'\bandroid\b',whole)
  if not a or not b or abs(a.start()-b.start())>50:return
  i=min(a.start(),b.start());end=max(a.end(),b.end())
  return whole[i:end],whole[max(0,i-25):end+45]
 if signal=='可充电' and re.search(r'non[- ]?rechargeable|not rechargeable|nicht (?:wieder)?aufladbar|nicht aufladbar|non ricaricabile|non rechargeable|no recargable|充電不可|充電非対応',whole):return
 if signal=='磁吸' and re.search(r'\b(?:charging tips?|usb tips?|micro tips?|type[- ]?c tips?|charger case|case compatible|case holder|power bank (?:case|sleeve)|charging dock stand|replacement connector|charging adapter tips?)\b|(?:hülle|funda|coque|custodia) (?:für|para|pour|per)',whole):return
 if signal=='卡片形态' and re.search(r'(?:case|holder|pouch|skin) (?:compatible |designed )?(?:for|with) (?:apple )?air ?tag|wallet (?:case|holder)|(?:case|holder) for (?:smart )?tag|card holder|air ?tag holder',whole):return
 if signal=='高功率标示' and re.search(r'(?:not (?:compatible )?(?:for|with)|except|incompatible with|nicht (?:für|mit)|non compatibile con|no compatible con|非対応)[^;.)]{0,45}\d+\s*w\b',whole):return
 if signal=='卡片形态' and re.search(r'\b(?:graphics?|sim|sd|access|gift|memory|holder|holder for|tray|emergency)\s*(?:cards?)\b|cardholder|kartenhalter|^apple\s+air\s?tag\b',whole):return
 if signal=='降噪' and re.search(r'\bnon[-\s]?noise|\bwithout anc|not (?:support|for)|no anc|non[- ]anc|senza anc|pas (?:compatible|de réduction)|kein anc|nicht für|anc version|microphone (?:with )?noise|noise cancel\w* (?:boom )?mic',whole):return
 if signal=='高速接口' and re.search(r'charging only|without data|no data transfer|充電専用',whole):return
 for part in parts:
  for m in re.finditer(pattern,part):
   before=part[max(0,m.start()-20):m.start()];after=part[m.end():m.end()+28]
   if re.search(r'\b(?:not|non|no|without|sans|nicht|ohne|kein|except|sin)[ -]*(?:active |support |compatible with )?$',before):continue
   if signal in ('高速标示','高速接口') and re.match(r'\s*[,.]?\s*(?:[0-9]|ports?\b|pins?\b|(?:to|en|in|合)\s*(?:one|1)\b)',after):continue
   if signal=='自带线' and re.search(r'\b(?:plug|stand|flashlight|wall|light|socket|outlet|charger|lamp)\b',m.group(0)):continue
   if signal=='多屏输出' and re.search('switch $|playstation $',before):continue
   excerpt=part[max(0,m.start()-38):m.end()+62]
   return m.group(0),excerpt
 return None


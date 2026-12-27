'use strict';
// 支持常规 npm 安装、显式路径与当前维护电脑的已有运行库。不会自动安装或访问外网。
const path=require('node:path'),fs=require('node:fs');
const {DNS_PLAYWRIGHT_MODULE,DNS_BROWSER_EXECUTABLE,USERPROFILE,LOCALAPPDATA}=process.env;
const fallback=USERPROFILE&&path.join(USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
let chromium;
for(const modulePath of [DNS_PLAYWRIGHT_MODULE,'playwright',fallback].filter(Boolean)){
  try{chromium=require(modulePath).chromium;break}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e}
}
if(!chromium)throw Error('当前环境缺少 Playwright，请指定 DNS_PLAYWRIGHT_MODULE。');
const legacy=LOCALAPPDATA&&path.join(LOCALAPPDATA,'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const executablePath=DNS_BROWSER_EXECUTABLE||process.env.CHROME_PATH||(legacy&&fs.existsSync(legacy)?legacy:undefined);
module.exports={chromium,executablePath};

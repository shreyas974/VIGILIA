// The picture sheet: lit rooms, shop shelves and signs on one 2048 x 2048 picture (assets/textures/picture_color.png).
// Chrome draws it, because the signs carry Kannada. Places are listed in PLACES and used by street.py.
//   node scripts/street/pictures.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = new URL("../../", import.meta.url);
const { chromium } = createRequire(new URL("web/package.json", root))("playwright");
const { defaultChrome } = await import(new URL("web/e2e/chrome.mjs", root));
const data = async (path, type) => `data:${type};base64,${(await readFile(new URL(path, root))).toString("base64")}`;
const room = (name) => data(`assets/textures/rooms/${name}.png`, "image/png");

const inter = { 500: "medium", 700: "bold", 800: "extrabold" };
const fonts = (await Promise.all([
  ...Object.entries(inter).map(async ([w, n]) => `@font-face{font-family:Sign;font-weight:${w};src:url(${await data(`web/fonts/inter-${n}.woff2`, "font/woff2")})}`),
  data("web/fonts/lohit-kannada.woff2", "font/woff2").then((u) => `@font-face{font-family:Kan;src:url(${u})}`),
])).join("");

/** name: [x, y, w, h, css, html] in pixels from the top left */
const cross = (c, s = 60) => `<svg viewBox="0 0 100 100" style="width:${s}%;height:${s}%"><path fill="${c}" d="M35 5h30v30h30v30H65v30H35V65H5V35h30z"/></svg>`;
const parts = {};
for (let i = 0; i < 8; i++) parts[`room${i}`] = [(i % 4) * 512, Math.floor(i / 4) * 512, 512, 512, "", `<img src="${await room(`room${i}`)}">`];
Object.assign(parts, {
  chemist: [0, 1024, 512, 512, "", `<img src="${await room("chemist")}">`],
  stall: [512, 1024, 512, 512, "", `<img src="${await room("stall")}">`],
  pharmacy: [1024, 1024, 1024, 192, "background:#0e6b43;color:#fff;gap:34px", `<b style="display:grid;place-items:center;width:150px;height:150px;background:#fff;border-radius:14px">${cross("#0e8a50", 78)}</b><span><i style="font-size:84px">ಔಷಧಿ ಅಂಗಡಿ</i><em style="font-size:46px;letter-spacing:.16em">PHARMACY</em></span>`],
  tea: [1024, 1216, 1024, 192, "background:#b3261e;color:#ffe9b0;gap:40px", `<span><i style="font-size:82px">ಕಾಫಿ · ಟೀ ಅಂಗಡಿ</i><em style="font-size:44px;color:#fff;letter-spacing:.1em">COFFEE  TEA  BISCUITS</em></span>`],
  street: [1024, 1408, 512, 128, "background:#0d5a3a;color:#fff;border:6px solid #e9e6da;box-sizing:border-box", `<span><i style="font-size:52px">5ನೇ ಅಡ್ಡರಸ್ತೆ</i><em style="font-size:30px;letter-spacing:.06em">5th CROSS ROAD</em></span>`],
  busname: [1536, 1408, 512, 128, "background:#12407a;color:#fff", `<span><i style="font-size:56px">ಬಸ್ ನಿಲ್ದಾಣ</i><em style="font-size:28px;letter-spacing:.14em">BUS STOP</em></span>`],
  poster: [0, 1536, 384, 512, "background:#1d3d32;color:#fff3dd;align-content:center", `<span style="padding:0 26px"><em style="font-size:26px;letter-spacing:.24em;color:#ffcf86">VIGILIA</em><i style="font-size:46px;margin:38px 0 10px">ನೀವು ಚೆನ್ನಾಗಿದ್ದೀರಾ?</i><em style="font-size:40px">Are you okay?</em><em style="font-size:21px;font-weight:500;margin-top:44px;line-height:1.5;color:#cfe0d6">Walk home with somebody<br>who notices.</em></span>`],
  notice: [384, 1536, 640, 512, "background:#6d4a2c;display:block;position:relative", [
    [26, 24, 180, 236, "#efe9da", "ಸೂಚನೆ", 30], [232, 38, 170, 210, "#e3ecf0", "ನೀರು ಸರಬರಾಜು", 22], [430, 22, 184, 250, "#f4e3b4", "ಸಭೆ", 34], [40, 288, 220, 196, "#f0efe8", "ಕಳೆದುಹೋಗಿದೆ", 24], [290, 274, 132, 214, "#e7d3d0", "ಯೋಗ", 30], [452, 300, 160, 184, "#dfe8d6", "ಉದ್ಯಾನ", 26],
  ].map(([x, y, w, h, c, t, s], i) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${c};color:#28241d;transform:rotate(${[-1.6, 1.2, -0.6, 1.5, -1.1, 2][i]}deg);box-shadow:0 3px 5px #0007"><i style="font-size:${s}px;padding:16px 12px 6px;text-align:left">${t}</i>${Array.from({ length: Math.floor((h - 80) / 15) }, (_, k) => `<u style="display:block;height:4px;margin:0 14px 11px;width:${[72, 80, 64, 76, 50, 78, 70][(k + i) % 7]}%;background:#28241d66"></u>`).join("")}</div>`).join("")],
  cross: [1024, 1536, 256, 256, "background:#06170f", cross("#35ff9a", 84)],
  hospital: [1280, 1536, 256, 256, "background:#12407a;color:#fff;border:10px solid #fff;box-sizing:border-box", `<em style="font-size:190px;font-weight:800">H</em>`],
  police: [1536, 1536, 256, 256, "background:#8f1d1d;color:#fff;border:10px solid #fff;box-sizing:border-box", `<span><i style="font-size:52px">ಪೊಲೀಸ್</i><em style="font-size:40px;letter-spacing:.06em">POLICE</em></span>`],
  metro: [1792, 1536, 256, 256, "background:#4a2a6d;color:#fff;border:10px solid #fff;box-sizing:border-box", `<span><i style="font-size:56px">ಮೆಟ್ರೋ</i><em style="font-size:38px;letter-spacing:.08em">METRO</em></span>`],
  tolet: [1024, 1792, 256, 160, "background:#f3efe2;color:#b3261e", `<span><i style="font-size:34px">ಬಾಡಿಗೆಗೆ ಇದೆ</i><em style="font-size:44px;font-weight:800">TO LET</em></span>`],
  noparking: [1280, 1792, 256, 160, "background:#fff;color:#b3261e", `<span><i style="font-size:23px;line-height:1.3">ಗೇಟ್ ಮುಂದೆ ವಾಹನ<br>ನಿಲ್ಲಿಸಬೇಡಿ</i><em style="font-size:26px;font-weight:800">NO PARKING</em></span>`],
  n12: [1536, 1792, 128, 88, "background:#1d1d1d;color:#e8c98a", `<em style="font-size:52px">12</em>`],
  n14: [1664, 1792, 128, 88, "background:#1d1d1d;color:#e8c98a", `<em style="font-size:52px">14</em>`],
  n16: [1792, 1792, 128, 88, "background:#1d1d1d;color:#e8c98a", `<em style="font-size:52px">16</em>`],
  n18: [1920, 1792, 128, 88, "background:#1d1d1d;color:#e8c98a", `<em style="font-size:52px">18</em>`],
  home: [1536, 1880, 256, 128, "background:#2a1a10;color:#f0cf92", `<span><i style="font-size:52px">ಮನೆ</i><em style="font-size:26px;letter-spacing:.2em">HOME</em></span>`],
  white: [1984, 1984, 64, 64, "background:#fff", ""],
});

const html = `<!doctype html><meta charset="utf-8"><style>${fonts}
*{margin:0}body{width:2048px;height:2048px;background:#000;position:relative;font-family:Sign,Kan}
body>div{position:absolute;overflow:hidden;display:flex;align-items:center;justify-content:center;text-align:center}
i,em{display:block;font-style:normal;line-height:1.12}i{font-family:Kan;font-weight:400;-webkit-text-stroke:.018em currentColor}em{font-family:Sign;font-weight:700}img{width:100%;height:100%}</style>
${Object.entries(parts).map(([, [x, y, w, h, css, body]]) => `<div style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}">${body}</div>`).join("")}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || defaultChrome() });
const page = await browser.newPage({ viewport: { width: 2048, height: 2048 } });
await page.setContent(html, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);
await mkdir(new URL("assets/textures/", root), { recursive: true });
await page.screenshot({ path: fileURLToPath(new URL("assets/textures/picture_color.png", root)) });
await browser.close();
const uv = Object.fromEntries(Object.entries(parts).map(([k, [x, y, w, h]]) => [k, [(x + 2) / 2048, 1 - (y + h - 2) / 2048, (x + w - 2) / 2048, 1 - (y + 2) / 2048]]));
await writeFile(new URL("assets/textures/picture_places.json", root), JSON.stringify(uv, null, 1));
console.log(Object.keys(uv).length, "pictures");

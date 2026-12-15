// SPDX-License-Identifier: MPL-2.0
// Single vector source for the browser, Windows shells and high-DPI shortcuts.
const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(__dirname, "../../.build");
const {Resvg} = require(path.join(dir,"branding/node_modules/@resvg/resvg-js"));
const svg = fs.readFileSync(path.resolve(__dirname, "../../src/ui/mark.svg"));
const sizes = [16,20,24,28,32,36,40,48,64,72,96,128,256];
const index = Buffer.alloc(6 + sizes.length * 16);
index.writeUInt16LE(1, 2);
index.writeUInt16LE(sizes.length, 4);
let pos = index.length;
const images = sizes.map((width,i) => {
  const png = new Resvg(svg, {fitTo:{mode:"width",value:width}}).render().asPng();
  fs.writeFileSync(path.join(dir, "icon"+width+".png"),png);
  const p = 6 + i*16;
  index[p] = index[p+1] = width & 255;
  index.writeUInt16LE(1,p+4);
  index.writeUInt16LE(32,p+6);
  index.writeUInt32LE(png.length,p+8);
  index.writeUInt32LE(pos,p+12);
  pos += png.length;
  return png;
});
fs.writeFileSync(path.join(dir,"Aurenza.ico"),Buffer.concat([index,...images]));

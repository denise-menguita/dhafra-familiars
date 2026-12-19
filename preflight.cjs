const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");
process.chdir(__dirname);

function check(file) {
  const stat = fs.statSync(file);
  assert.ok(stat.isFile() && stat.size > 0, "Empty or missing: " + file);
  if (file.endsWith(".jpg") || file.endsWith(".png") || file.endsWith(".bin")) {
    assert.notEqual(fs.readFileSync(file).subarray(0, 7).toString(), "version", "Unresolved Git LFS pointer: " + file);
  }
}
const html = fs.readFileSync("index.html", "utf8");
for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (!url.includes(":")) check(url.split("?")[0]);
}
for (const doc of ["JUDGES.md", "README.md"]) {
  for (const [, url] of fs.readFileSync(doc, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
    if (!url.includes(":") && !url.startsWith("#")) check(url.split("#")[0]);
  }
}
for (const file of ["assets/wildlife.png","assets/dhafra-cover.jpg","model/metadata.json"]) check(file);
const model = require("./model/model.json");
assert.ok(model.weightsManifest.length);
for (const group of model.weightsManifest) {
  assert.ok(group.paths.length);
  for (const shard of group.paths) check(path.join("model",shard));
}
const ids = require("./animals.json").map(a=>a.id);
assert.equal(new Set(ids).size,20);
assert.equal(ids.length,20);
console.log("PASS: local page resources, evidence links, artwork, model files and 20 unique species");

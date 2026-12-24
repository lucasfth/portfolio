import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { readFileSync, writeFileSync } from "fs";

const css = readFileSync("app/globals.css", "utf8");
const result = await postcss([tailwind()]).process(css, {
  from: "app/globals.css",
  to: "blood/dist/globals.css",
});
writeFileSync("blood/dist/globals.css", result.css);
console.log("CSS size:", result.css.length, "bytes");

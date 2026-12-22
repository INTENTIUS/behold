import { describe, expect, it } from "vitest";
import { sourceBlock } from "./source-block.js";

const source = ['resource "aws_s3_bucket" "artifacts" {', '  bucket = "a}"', "}", "", 'resource "aws_s3_bucket" "uploads" {', "  # not the end }", "  policy = <<EOT", "}", "EOT", "  tags = {", "    a = 1", "  }", "}", ""].join("\n");
const node = (over = {}, id = "shop/prod/aws_s3_bucket.uploads") => ({ id, attrs: { source, file: "storage.tf", root: "prod", line: 5, ...over } });

describe("a card's own block", () => {
  it("is the block its line starts, to its closing brace, with its line breaks", () => {
    const b = sourceBlock(node());
    expect(b.at).toBe("storage.tf:5-13, in prod");
    expect(b.text.split("\n")).toHaveLength(9);
    expect(b.text).toMatch(/^resource "aws_s3_bucket" "uploads" \{\n[\s\S]*\n\}$/);
    expect(sourceBlock(node({ line: 1 })).at).toBe("storage.tf:1-3, in prod");
  });
  it("names the module a card inside one is in, since its file is the module's", () => {
    expect(sourceBlock(node({}, "shop/prod/module.a/aws_s3_bucket.uploads")).at).toBe("storage.tf:5-13, in module.a");
  });
  it("is nothing for a card with no source or no line", () => {
    expect(sourceBlock({ id: "a", attrs: {}, sourceLoc: { file: "a.ts" } })).toBeNull();
    expect(sourceBlock(node({ line: undefined }))).toBeNull();
    expect(sourceBlock(node({ line: 99 }))).toBeNull();
  });
});

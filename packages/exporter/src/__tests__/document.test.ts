import { describe, expect, it } from "vitest";
import { createExportDocument } from "../document.js";

describe("createExportDocument", () => {
  it("wraps article HTML in a clean standalone export document", () => {
    const document = createExportDocument({
      title: "FaFa <Export> & Preview",
      articleHtml:
        '<section data-fafa-line="12"><p>导出正文</p><img src="data:image/png;base64,iVBORw0KGgo="></section>',
      width: 420,
    });

    expect(document).toContain('<meta charset="utf-8">');
    expect(document).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(document).toContain("<title>FaFa &lt;Export&gt; &amp; Preview</title>");
    expect(document).toContain("@page");
    expect(document).toContain("size: A4");
    expect(document).toContain("background: #fff");
    expect(document).toContain("max-width: 420px");
    expect(document).toContain("导出正文");
    expect(document).toContain("data:image/png;base64,iVBORw0KGgo=");
    expect(document).not.toContain("data-fafa-line");
    expect(document).not.toContain("fafa-preview-fab");
    expect(document).not.toContain("<script");
  });
});

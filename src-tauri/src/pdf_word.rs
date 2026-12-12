use std::{fs, io::Write, path::Path};

use lopdf::{content::Content, Document};
use serde::Serialize;
use tauri::{ipc::Channel, WebviewWindow};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use crate::{
    document_tools::{jpeg, open_pdf, persist_output, xml_text, DocumentResult, ToolResult},
    shelf_preview::{com_init, render_pdf_page},
};

const WORD_PAGE_LIMIT: u32 = 250;
const PAGE_CONTENT_LIMIT: usize = 8 * 1024 * 1024;
const WORD_MARGIN: u32 = 432;

#[derive(Serialize)]
pub struct WordProgress {
    current: u32,
    total: u32,
}

fn editable_text(pdf: &Document, number: u32, id: lopdf::ObjectId) -> Option<String> {
    if !pdf.get_page_annotations(id).ok()?.is_empty() {
        return None;
    }
    let raw = pdf
        .get_page_content_with_limit(id, PAGE_CONTENT_LIMIT)
        .ok()?;
    let content = Content::decode(&raw).ok()?;
    // If anything other than text is painted, preserve the full page instead
    // of dropping its artwork, diagrams, form fields or vector outlines.
    if content.operations.iter().any(|operation| {
        !matches!(
            operation.operator.as_str(),
            "BT" | "ET"
                | "Tf"
                | "TJ"
                | "Tj"
                | "Td"
                | "TD"
                | "Tm"
                | "T*"
                | "TL"
                | "Tc"
                | "Tw"
                | "Tz"
                | "Ts"
                | "'"
                | "\""
                | "q"
                | "Q"
                | "cm"
                | "g"
                | "G"
                | "rg"
                | "RG"
                | "k"
                | "K"
                | "CS"
                | "cs"
                | "SC"
                | "sc"
                | "SCN"
                | "scn"
                | "BMC"
                | "BDC"
                | "EMC"
        )
    }) {
        return None;
    }
    let text = pdf
        .extract_text_chunks_with_limit(&[number], PAGE_CONTENT_LIMIT)
        .into_iter()
        .collect::<Result<Vec<_>, _>>()
        .ok()?
        .join("");
    let cleaned = text.trim();
    (!cleaned.is_empty() && !cleaned.contains('\u{fffd}')).then(|| cleaned.to_owned())
}

fn section(width: u32, height: u32) -> String {
    let orientation = if width > height {
        r#" w:orient="landscape""#
    } else {
        ""
    };
    format!(
        r#"<w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="{width}" w:h="{height}"{orientation}/><w:pgMar w:top="{WORD_MARGIN}" w:right="{WORD_MARGIN}" w:bottom="{WORD_MARGIN}" w:left="{WORD_MARGIN}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>"#
    )
}

fn drawing(index: u32, width: u64, height: u64) -> String {
    format!(
        r#"<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
<wp:extent cx="{width}" cy="{height}"/><wp:docPr id="{index}" name="PDF {index}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>
<pic:nvPicPr><pic:cNvPr id="{index}" name="PDF {index}"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rId{index}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{width}" cy="{height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"#
    )
}

fn write_word(
    source: &Path,
    destination: &Path,
    mut progress: impl FnMut(u32, u32),
) -> ToolResult<DocumentResult> {
    if !destination.is_absolute()
        || !destination
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case("docx"))
    {
        return Err("output");
    }
    if destination.exists() {
        return Err("exists");
    }
    com_init();
    let (win_pdf, total) = open_pdf(source, WORD_PAGE_LIMIT)?;
    let parsed = Document::load(source).ok();
    let page_ids = parsed.as_ref().map(Document::get_pages).unwrap_or_default();
    let folder = destination.parent().ok_or("output")?;
    let mut part = tempfile::NamedTempFile::new_in(folder).map_err(|_| "output")?;
    let mut zip = ZipWriter::new(part.as_file_mut());
    let store = SimpleFileOptions::default();
    let compress = store.compression_method(CompressionMethod::Deflated);
    zip.start_file("[Content_Types].xml", compress)
        .map_err(|_| "output")?;
    zip.write_all(br#"<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#).map_err(|_| "output")?;
    zip.start_file("_rels/.rels", compress)
        .map_err(|_| "output")?;
    zip.write_all(br#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#).map_err(|_| "output")?;

    let mut body = String::from(
        r#"<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>"#,
    );
    let mut relations = String::from(
        r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#,
    );
    progress(0, total);
    for number in 1..=total {
        let size = win_pdf
            .GetPage(number - 1)
            .and_then(|page| page.Size())
            .map_err(|_| "input")?;
        // Windows returns dimensions in DIPs. Word expects twips for the page.
        let width = (size.Width * 15.).round().clamp(2880., 31_680.) as u32;
        let height = (size.Height * 15.).round().clamp(2880., 31_680.) as u32;
        let text = parsed
            .as_ref()
            .and_then(|pdf| editable_text(pdf, number, *page_ids.get(&number)?));
        if let Some(text) = text {
            for line in text.lines() {
                body.push_str(r#"<w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r><w:t xml:space="preserve">"#);
                body.push_str(&xml_text(line));
                body.push_str("</w:t></w:r></w:p>");
            }
        } else {
            let bytes = render_pdf_page(&win_pdf, number - 1, 1500).map_err(|_| "input")?;
            let image = image::load_from_memory(&bytes).map_err(|_| "input")?;
            let fit = (f64::from(width - WORD_MARGIN * 2) / f64::from(image.width()))
                .min(f64::from(height - WORD_MARGIN * 2 - 380) / f64::from(image.height()));
            let cx = (f64::from(image.width()) * fit * 635.).round() as u64;
            let cy = (f64::from(image.height()) * fit * 635.).round() as u64;
            zip.start_file(format!("word/media/page-{number}.jpg"), store)
                .map_err(|_| "output")?;
            zip.write_all(&jpeg(image, 87)?).map_err(|_| "output")?;
            relations.push_str(&format!(r#"<Relationship Id="rId{number}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/page-{number}.jpg"/>"#));
            body.push_str(&drawing(number, cx, cy));
        }
        let properties = section(width, height);
        if number < total {
            body.push_str(&format!(
                "<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\"/>{properties}</w:pPr></w:p>"
            ));
        } else {
            body.push_str(&properties);
        }
        progress(number, total);
    }
    body.push_str("</w:body></w:document>");
    relations.push_str("</Relationships>");
    for (name, contents) in [
        ("word/document.xml", body),
        ("word/_rels/document.xml.rels", relations),
    ] {
        zip.start_file(name, compress).map_err(|_| "output")?;
        zip.write_all(contents.as_bytes()).map_err(|_| "output")?;
    }
    zip.finish().map_err(|_| "output")?;
    let bytes = fs::metadata(part.path()).map_err(|_| "output")?.len();
    persist_output(part, destination)?;
    Ok(DocumentResult {
        bytes,
        saved: true,
        original_bytes: None,
    })
}

#[tauri::command]
pub async fn document_to_word(
    window: WebviewWindow,
    path: String,
    destination: String,
    progress: Channel<WordProgress>,
) -> ToolResult<DocumentResult> {
    if window.label() != "main" {
        return Err("input");
    }
    tauri::async_runtime::spawn_blocking(move || {
        write_word(
            Path::new(&path),
            Path::new(&destination),
            |current, total| {
                let _ = progress.send(WordProgress { current, total });
            },
        )
    })
    .await
    .map_err(|_| "output")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn word_preserves_an_image_and_extracts_text_in_a_pdf_over_24_pages() {
        use lopdf::{dictionary, Object, Stream};
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("mixed.pdf");
        let output = dir.path().join("mixed.docx");
        let mut pdf = Document::with_version("1.4");
        let pages_id = pdf.new_object_id();
        let font = pdf.add_object(
            dictionary! { "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica" },
        );
        let image = pdf.add_object(Stream::new(dictionary! {
            "Type"=>"XObject", "Subtype"=>"Image", "Width"=>2, "Height"=>2, "ColorSpace"=>"DeviceRGB", "BitsPerComponent"=>8
        }, vec![255,0,0, 0,0,255, 255,255,0, 0,255,0]));
        let mut pages = vec![];
        for number in 1..=30 {
            let content = if number == 2 {
                "q 200 0 0 200 40 100 cm /Picture Do Q".to_owned()
            } else {
                format!("BT /F1 18 Tf 35 200 Td (Editable page {number}) Tj ET")
            };
            let stream = pdf.add_object(Stream::new(dictionary! {}, content.into_bytes()));
            let page = pdf.add_object(dictionary! {
                "Type"=>"Page", "Parent"=>pages_id, "Contents"=>stream, "MediaBox"=>vec![0.into(),0.into(),300.into(),300.into()],
                "Resources"=>dictionary! { "Font"=>dictionary!{"F1"=>font},"XObject"=>dictionary!{"Picture"=>image} }
            });
            pages.push(Object::Reference(page));
        }
        pdf.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! { "Type"=>"Pages", "Count"=>30, "Kids"=>pages }),
        );
        let catalog = pdf.add_object(dictionary! { "Type"=>"Catalog", "Pages"=>pages_id });
        pdf.trailer.set("Root", catalog);
        pdf.save(&input).unwrap();

        let mut last = 0;
        let result = write_word(&input, &output, |current, _| last = current).unwrap();
        assert!(result.saved);
        assert_eq!(last, 30);
        let mut zip = zip::ZipArchive::new(fs::File::open(&output).unwrap()).unwrap();
        let mut document = String::new();
        zip.by_name("word/document.xml")
            .unwrap()
            .read_to_string(&mut document)
            .unwrap();
        assert!(document.contains("Editable page 30"));
        assert!(document.contains(r#"r:embed="rId2""#));
        assert!(zip.by_name("word/media/page-2.jpg").unwrap().size() > 0);
        assert!(zip.by_name("word/media/page-1.jpg").is_err());
        assert!(matches!(
            write_word(&input, &output, |_, _| {}),
            Err("exists")
        ));
    }
}

use std::{
    fs,
    io::{Cursor, Write},
    path::Path,
};

use flate2::{write::ZlibEncoder, Compression};
use image::{codecs::jpeg::JpegEncoder, imageops::FilterType, DynamicImage, ImageFormat};
use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;
use windows::{core::HSTRING, Data::Pdf::PdfDocument, Storage::StorageFile};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

use crate::{shelf_image::read_image, shelf_preview::render_pdf_page};

const MAX_PAGES: u32 = 24;
const MAX_PDF_SIZE: u64 = 150 * 1024 * 1024;
const MAX_OUTPUT_SIZE: usize = 100 * 1024 * 1024;
pub(crate) type ToolResult<T> = Result<T, &'static str>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Operation {
    ImagesPdf,
    CompressPdf,
    ImagesJpg,
    ImagesPng,
}

#[derive(Deserialize)]
pub struct DocumentJob {
    operation: Operation,
    paths: Vec<String>,
    destination: String,
    quality: u8,
    size: u32,
}

#[derive(Serialize)]
pub struct DocumentResult {
    pub(crate) bytes: u64,
    pub(crate) saved: bool,
    pub(crate) original_bytes: Option<u64>,
}

pub(crate) fn open_pdf(path: &Path, page_limit: u32) -> ToolResult<(PdfDocument, u32)> {
    let data = fs::metadata(path).map_err(|_| "input")?;
    if !data.is_file() {
        return Err("input");
    }
    if data.len() > MAX_PDF_SIZE {
        return Err("limit");
    }
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.to_string_lossy().as_ref()))
        .and_then(|operation| operation.join())
        .map_err(|_| "input")?;
    let document = PdfDocument::LoadFromFileAsync(&file)
        .and_then(|operation| operation.join())
        .map_err(|_| "input")?;
    let count = document.PageCount().map_err(|_| "input")?;
    if !(1..=page_limit).contains(&count) {
        return Err("limit");
    }
    Ok((document, count))
}

enum PageEncoding {
    Jpeg,
    GrayJpeg,
    Gray,
}

struct PdfPage {
    encoding: PageEncoding,
    data: Vec<u8>,
    width: u32,
    height: u32,
    paper: (f32, f32),
    margin: f32,
}

pub(crate) fn jpeg(image: DynamicImage, quality: u8) -> ToolResult<Vec<u8>> {
    let mut rgb = image.to_rgba8();
    for pixel in rgb.pixels_mut() {
        let alpha = u16::from(pixel.0[3]);
        for color in &mut pixel.0[..3] {
            *color = ((u16::from(*color) * alpha + 255 * (255 - alpha)) / 255) as u8;
        }
    }
    let rgb = DynamicImage::ImageRgba8(rgb).into_rgb8();
    let mut bytes = Vec::new();
    JpegEncoder::new_with_quality(&mut bytes, quality)
        .encode_image(&rgb)
        .map_err(|_| "output")?;
    Ok(bytes)
}

fn shrink(image: DynamicImage, size: u32) -> DynamicImage {
    if image.width().max(image.height()) > size {
        image.resize(size, size, FilterType::Lanczos3)
    } else {
        image
    }
}

fn page(image: DynamicImage, quality: u8, paper: (f32, f32), margin: f32) -> ToolResult<PdfPage> {
    Ok(PdfPage {
        encoding: PageEncoding::Jpeg,
        width: image.width(),
        height: image.height(),
        paper,
        margin,
        data: jpeg(image, quality)?,
    })
}

fn pdf_object(bytes: &mut Vec<u8>, offsets: &mut Vec<usize>, content: &[u8]) -> ToolResult<()> {
    offsets.push(bytes.len());
    writeln!(bytes, "{} 0 obj", offsets.len()).map_err(|_| "output")?;
    bytes.extend_from_slice(content);
    bytes.extend_from_slice(b"\nendobj\n");
    Ok(())
}

fn build_pdf(pages: Vec<PdfPage>) -> ToolResult<Vec<u8>> {
    let mut bytes = b"%PDF-1.4\n%\xc3\xa2\xc3\xa3\xc3\x8f\xc3\x93\n".to_vec();
    let mut offsets = Vec::new();
    pdf_object(
        &mut bytes,
        &mut offsets,
        b"<< /Type /Catalog /Pages 2 0 R >>",
    )?;
    let kids = (0..pages.len())
        .map(|index| format!("{} 0 R", 3 + index * 3))
        .collect::<Vec<_>>()
        .join(" ");
    let tree = format!("<< /Type /Pages /Count {} /Kids [{kids}] >>", pages.len());
    pdf_object(&mut bytes, &mut offsets, tree.as_bytes())?;
    for (index, image) in pages.into_iter().enumerate() {
        let id = 3 + index * 3;
        let (paper_w, paper_h) = image.paper;
        let ratio = ((paper_w - image.margin * 2.) / image.width as f32)
            .min((paper_h - image.margin * 2.) / image.height as f32);
        let w = image.width as f32 * ratio;
        let h = image.height as f32 * ratio;
        let x = (paper_w - w) / 2.;
        let y = (paper_h - h) / 2.;
        let content = format!("q\n{w:.3} 0 0 {h:.3} {x:.3} {y:.3} cm\n/Image Do\nQ\n");
        let page = format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {paper_w:.3} {paper_h:.3}] /Resources << /XObject << /Image {} 0 R >> >> /Contents {} 0 R >>", id + 1, id + 2);
        pdf_object(&mut bytes, &mut offsets, page.as_bytes())?;
        let (space, filter) = match image.encoding {
            PageEncoding::Jpeg => ("DeviceRGB", "DCTDecode"),
            PageEncoding::Gray => ("DeviceGray", "FlateDecode"),
            PageEncoding::GrayJpeg => ("DeviceGray", "DCTDecode"),
        };
        let mut object = format!("<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /{space} /BitsPerComponent 8 /Filter /{filter} /Length {} >>\nstream\n", image.width, image.height, image.data.len()).into_bytes();
        object.extend_from_slice(&image.data);
        object.extend_from_slice(b"\nendstream");
        pdf_object(&mut bytes, &mut offsets, &object)?;
        let stream = format!(
            "<< /Length {} >>\nstream\n{content}endstream",
            content.len()
        );
        pdf_object(&mut bytes, &mut offsets, stream.as_bytes())?;
    }
    let xref = bytes.len();
    writeln!(bytes, "xref\n0 {}\n0000000000 65535 f ", offsets.len() + 1).map_err(|_| "output")?;
    for offset in &offsets {
        writeln!(bytes, "{offset:010} 00000 n ").map_err(|_| "output")?;
    }
    writeln!(
        bytes,
        "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF",
        offsets.len() + 1
    )
    .map_err(|_| "output")?;
    Ok(bytes)
}

fn images_pdf(paths: &[String], quality: u8, size: u32) -> ToolResult<Vec<u8>> {
    let images = paths
        .iter()
        .map(|path| {
            let image = shrink(read_image(Path::new(path)).map_err(|_| "input")?, size);
            let paper = if image.width() > image.height() {
                (841.89, 595.28)
            } else {
                (595.28, 841.89)
            };
            page(image, quality, paper, 18.)
        })
        .collect::<ToolResult<Vec<_>>>()?;
    build_pdf(images)
}

fn compressed_page(image: DynamicImage, quality: u8, paper: (f32, f32)) -> ToolResult<PdfPage> {
    let rgb = image.into_rgb8();
    let gray = rgb
        .pixels()
        .all(|pixel| pixel[0] == pixel[1] && pixel[0] == pixel[2]);
    if !gray {
        return page(DynamicImage::ImageRgb8(rgb), quality, paper, 0.);
    }
    let width = rgb.width();
    let height = rgb.height();
    let gray = DynamicImage::ImageRgb8(rgb).into_luma8();
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(gray.as_raw()).map_err(|_| "output")?;
    let gray_bytes = encoder.finish().map_err(|_| "output")?;
    let mut encoded = Vec::new();
    JpegEncoder::new_with_quality(&mut encoded, quality)
        .encode_image(&gray)
        .map_err(|_| "output")?;
    if gray_bytes.len() <= encoded.len() {
        return Ok(PdfPage {
            encoding: PageEncoding::Gray,
            data: gray_bytes,
            width,
            height,
            paper,
            margin: 0.,
        });
    }
    Ok(PdfPage {
        encoding: PageEncoding::GrayJpeg,
        data: encoded,
        width,
        height,
        paper,
        margin: 0.,
    })
}

fn rebuild_pdf(document: &PdfDocument, count: u32, quality: u8, size: u32) -> ToolResult<Vec<u8>> {
    let mut pages = Vec::with_capacity(count as usize);
    for index in 0..count {
        let dimensions = document
            .GetPage(index)
            .and_then(|page| page.Size())
            .map_err(|_| "input")?;
        let input = render_pdf_page(document, index, size).map_err(|_| "input")?;
        let image = image::load_from_memory(&input).map_err(|_| "input")?;
        pages.push(compressed_page(
            image,
            quality,
            (dimensions.Width * 0.75, dimensions.Height * 0.75),
        )?);
    }
    build_pdf(pages)
}

fn compress_pdf(path: &Path, quality: u8, size: u32) -> ToolResult<Option<Vec<u8>>> {
    crate::shelf_preview::com_init();
    let (document, count) = open_pdf(path, MAX_PAGES)?;
    let original = fs::metadata(path).map_err(|_| "input")?.len();
    let output = rebuild_pdf(&document, count, quality, size)?;
    if (output.len() as u64) < original {
        return Ok(Some(output));
    }
    // A document made of text or flat graphics can already be smaller than its rendered copy.
    // Try one more resolution while keeping a useful minimum for reading.
    let fallback = rebuild_pdf(&document, count, quality.min(48), (size / 2).max(640))?;
    Ok(((fallback.len() as u64) < original).then_some(fallback))
}

fn zip_entry(
    writer: &mut ZipWriter<Cursor<Vec<u8>>>,
    name: &str,
    contents: &[u8],
) -> ToolResult<()> {
    writer
        .start_file(
            name,
            SimpleFileOptions::default().compression_method(CompressionMethod::Deflated),
        )
        .map_err(|_| "output")?;
    writer.write_all(contents).map_err(|_| "output")
}

fn convert_images(paths: &[String], jpg: bool, quality: u8, size: u32) -> ToolResult<Vec<u8>> {
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    let mut total = 0usize;
    for (index, input) in paths.iter().enumerate() {
        let path = Path::new(input);
        let image = shrink(read_image(path).map_err(|_| "input")?, size);
        let bytes = if jpg {
            jpeg(image, quality)?
        } else {
            let mut bytes = Cursor::new(Vec::new());
            image
                .write_to(&mut bytes, ImageFormat::Png)
                .map_err(|_| "output")?;
            bytes.into_inner()
        };
        total += bytes.len();
        if total > MAX_OUTPUT_SIZE {
            return Err("limit");
        }
        if paths.len() == 1 {
            return Ok(bytes);
        }
        let stem: String = path
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("image")
            .chars()
            .filter(|character| {
                !character.is_control()
                    && !matches!(
                        character,
                        '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'
                    )
            })
            .take(80)
            .collect();
        let ext = if jpg { "jpg" } else { "png" };
        zip_entry(
            &mut archive,
            &format!("{:02}-{stem}.{ext}", index + 1),
            &bytes,
        )?;
    }
    Ok(archive.finish().map_err(|_| "output")?.into_inner())
}

pub(crate) fn xml_text(value: &str) -> String {
    value
        .chars()
        .filter(|character| !character.is_control() || *character == '\t')
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

pub(crate) fn persist_output(file: tempfile::NamedTempFile, destination: &Path) -> ToolResult<()> {
    file.persist_noclobber(destination)
        .map(|_| ())
        .map_err(|error| {
            if error.error.kind() == std::io::ErrorKind::AlreadyExists {
                "exists"
            } else {
                "output"
            }
        })
}

fn run_job(job: DocumentJob) -> ToolResult<DocumentResult> {
    let count = job.paths.len();
    if !(1..=MAX_PAGES as usize).contains(&count)
        || !(35..=95).contains(&job.quality)
        || !(720..=2400).contains(&job.size)
    {
        return Err("limit");
    }
    let destination = Path::new(&job.destination);
    if !destination.is_absolute() {
        return Err("output");
    }
    let source = Path::new(&job.paths[0]);
    let mut original_bytes = None;
    let (bytes, extension) = match job.operation {
        Operation::ImagesPdf => (images_pdf(&job.paths, job.quality, job.size)?, "pdf"),
        Operation::CompressPdf if count == 1 => {
            let original = fs::metadata(source).map_err(|_| "input")?.len();
            original_bytes = Some(original);
            match compress_pdf(source, job.quality, job.size)? {
                Some(bytes) => (bytes, "pdf"),
                None => {
                    return Ok(DocumentResult {
                        bytes: original,
                        saved: false,
                        original_bytes,
                    })
                }
            }
        }
        Operation::ImagesJpg => (
            convert_images(&job.paths, true, job.quality, job.size)?,
            if count == 1 { "jpg" } else { "zip" },
        ),
        Operation::ImagesPng => (
            convert_images(&job.paths, false, job.quality, job.size)?,
            if count == 1 { "png" } else { "zip" },
        ),
        _ => return Err("input"),
    };
    if !destination
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case(extension))
    {
        return Err("output");
    }
    let directory = destination.parent().ok_or("output")?;
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|_| "output")?;
    file.write_all(&bytes).map_err(|_| "output")?;
    persist_output(file, destination)?;
    Ok(DocumentResult {
        bytes: bytes.len() as u64,
        saved: true,
        original_bytes,
    })
}

#[tauri::command]
pub async fn document_run(window: WebviewWindow, job: DocumentJob) -> ToolResult<DocumentResult> {
    if window.label() != "main" {
        return Err("input");
    }
    tauri::async_runtime::spawn_blocking(move || run_job(job))
        .await
        .map_err(|_| "output")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_pdf_has_two_readable_pages() {
        let dir = tempfile::tempdir().unwrap();
        let output = dir.path().join("test.pdf");
        let raster = || DynamicImage::new_rgb8(80, 100);
        let pages = vec![
            page(raster(), 75, (595., 841.), 0.).unwrap(),
            page(raster(), 80, (841., 595.), 0.).unwrap(),
        ];
        fs::write(&output, build_pdf(pages).unwrap()).unwrap();
        crate::shelf_preview::com_init();
        let (document, count) = open_pdf(&output, MAX_PAGES).unwrap();
        assert_eq!(count, 2);
        assert!(!render_pdf_page(&document, 1, 120).unwrap().is_empty());
    }

    #[test]
    fn larger_pdf_gets_a_smaller_readable_copy() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("original.pdf");
        let original = image::RgbImage::from_fn(1240, 1560, |x, y| {
            let seed = x.wrapping_mul(19_397) ^ y.wrapping_mul(115_573);
            image::Rgb([(seed >> 4) as u8, (seed >> 6) as u8, (seed >> 11) as u8])
        });
        let pages = vec![page(DynamicImage::ImageRgb8(original), 95, (595., 841.), 0.).unwrap()];
        fs::write(&source, build_pdf(pages).unwrap()).unwrap();
        let output = compress_pdf(&source, 48, 960).unwrap().unwrap();
        assert!(output.len() as u64 <= fs::metadata(&source).unwrap().len() / 2);
        let copy_path = dir.path().join("copy.pdf");
        fs::write(&copy_path, output).unwrap();
        let (doc, count) = open_pdf(&copy_path, MAX_PAGES).unwrap();
        assert_eq!(count, 1);
        assert!(!render_pdf_page(&doc, 0, 160).unwrap().is_empty());
    }

    #[test]
    fn resized_jpegs_have_distinct_names_and_dimensions_in_the_zip() {
        use std::io::Read;
        let dir = tempfile::tempdir().unwrap();
        let img = DynamicImage::new_rgb8(1500, 1000);
        let paths: Vec<_> = ["sample.png", "sample.jpg"]
            .map(|name| {
                let path = dir.path().join(name);
                img.save(&path).unwrap();
                path.to_string_lossy().into_owned()
            })
            .into_iter()
            .collect();
        let bytes = convert_images(&paths, true, 48, 720).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        for name in ["01-sample.jpg", "02-sample.jpg"] {
            let mut entry = zip.by_name(name).unwrap();
            let mut bytes = Vec::new();
            entry.read_to_end(&mut bytes).unwrap();
            let image = image::load_from_memory(&bytes).unwrap();
            assert_eq!((image.width(), image.height()), (720, 480));
        }
    }
}

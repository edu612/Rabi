use std::{
    fs::{self, OpenOptions},
    io::{Cursor, Write},
    path::Path,
};

use base64::Engine;
use image::{imageops::FilterType, DynamicImage, ImageDecoder, ImageFormat, ImageReader};
use serde::{Deserialize, Serialize};
use tauri::WebviewWindow;

const MAX_SIDE: u32 = 16_384;
const MAX_PIXELS: u64 = 40_000_000;

#[derive(Clone, Copy, Deserialize)]
pub struct Crop {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
pub struct ShelfImage {
    width: u32,
    height: u32,
    preview: String,
}

pub(crate) fn read_image(path: &Path) -> Result<DynamicImage, &'static str> {
    let mut reader = ImageReader::open(path)
        .map_err(|_| "unreadable")?
        .with_guessed_format()
        .map_err(|_| "unreadable")?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(MAX_PIXELS * 8);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| "unreadable")?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err("tooLarge");
    }
    let orientation = decoder.orientation().map_err(|_| "unreadable")?;
    let mut image = DynamicImage::from_decoder(decoder).map_err(|_| "unreadable")?;
    image.apply_orientation(orientation);
    Ok(image)
}

fn cropped(image: DynamicImage, crop: Option<Crop>) -> Result<DynamicImage, &'static str> {
    let Some(crop) = crop else { return Ok(image) };
    if crop.width == 0
        || crop.height == 0
        || crop.x.saturating_add(crop.width) > image.width()
        || crop.y.saturating_add(crop.height) > image.height()
    {
        return Err("crop");
    }
    Ok(image.crop_imm(crop.x, crop.y, crop.width, crop.height))
}

fn as_png(image: DynamicImage) -> Result<String, &'static str> {
    let mut bytes = Cursor::new(Vec::new());
    image
        .write_to(&mut bytes, ImageFormat::Png)
        .map_err(|_| "unreadable")?;
    let data = base64::engine::general_purpose::STANDARD.encode(bytes.into_inner());
    Ok(format!("data:image/png;base64,{data}"))
}

#[tauri::command]
pub async fn shelf_image_preview(
    window: WebviewWindow,
    path: String,
    recognition: bool,
    crop: Option<Crop>,
) -> Result<ShelfImage, &'static str> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    tauri::async_runtime::spawn_blocking(move || {
        let image = cropped(read_image(Path::new(&path))?, crop)?;
        let (width, height) = (image.width(), image.height());
        let max_side = if recognition { 2560 } else { 752 };
        let image = if width.max(height) > max_side {
            image.resize(max_side, max_side, FilterType::Triangle)
        } else {
            image
        };
        Ok(ShelfImage {
            width,
            height,
            preview: as_png(image)?,
        })
    })
    .await
    .map_err(|_| "unreadable")?
}

fn export_image(
    source: &Path,
    dest: &Path,
    crop: Option<Crop>,
    scale: u32,
    replace: bool,
) -> Result<(), &'static str> {
    let format = match dest
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("png") => ImageFormat::Png,
        Some("jpg" | "jpeg") => ImageFormat::Jpeg,
        _ => return Err("saveFailed"),
    };
    if !dest.is_absolute() || !(10..=100).contains(&scale) {
        return Err("saveFailed");
    }

    let mut image = cropped(read_image(source)?, crop)?;
    if scale != 100 {
        let width = (image.width() * scale / 100).max(1);
        let height = (image.height() * scale / 100).max(1);
        image = image.resize_exact(width, height, FilterType::Triangle);
    }
    if format == ImageFormat::Jpeg {
        let mut rgba = image.into_rgba8();
        for pixel in rgba.pixels_mut() {
            let alpha = u16::from(pixel.0[3]);
            for channel in &mut pixel.0[..3] {
                *channel = ((u16::from(*channel) * alpha + 255 * (255 - alpha)) / 255) as u8;
            }
        }
        image = DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(rgba).into_rgb8());
    }

    let mut bytes = Cursor::new(Vec::new());
    image
        .write_to(&mut bytes, format)
        .map_err(|_| "saveFailed")?;
    if replace {
        if source != dest || !fs::symlink_metadata(source).is_ok_and(|info| info.is_file()) {
            return Err("saveFailed");
        }
        let parent = source.parent().ok_or("saveFailed")?;
        let mut temporary = tempfile::NamedTempFile::new_in(parent).map_err(|_| "saveFailed")?;
        temporary
            .write_all(bytes.get_ref())
            .map_err(|_| "saveFailed")?;
        temporary.as_file().sync_all().map_err(|_| "saveFailed")?;
        return temporary
            .persist(source)
            .map(|_| ())
            .map_err(|_| "saveFailed");
    }
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dest)
        .map_err(|error| {
            if error.kind() == std::io::ErrorKind::AlreadyExists {
                "exists"
            } else {
                "saveFailed"
            }
        })?;
    if file.write_all(bytes.get_ref()).is_err() {
        drop(file);
        let _ = fs::remove_file(dest);
        return Err("saveFailed");
    }
    Ok(())
}

#[tauri::command]
pub async fn shelf_export_image(
    window: WebviewWindow,
    path: String,
    destination: String,
    crop: Option<Crop>,
    scale: u32,
    replace: Option<bool>,
) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    tauri::async_runtime::spawn_blocking(move || {
        export_image(
            Path::new(&path),
            Path::new(&destination),
            crop,
            scale,
            replace.unwrap_or(false),
        )
    })
    .await
    .map_err(|_| "saveFailed")?
}

#[cfg(test)]
mod tests {
    use super::{export_image, Crop};

    #[test]
    fn export_crops_resizes_and_preserves_an_existing_destination() {
        let temp = tempfile::tempdir().unwrap();
        let source = temp.path().join("original.png");
        let destination = temp.path().join("copy.jpg");
        image::RgbaImage::from_pixel(20, 16, image::Rgba([10, 20, 30, 120]))
            .save(&source)
            .unwrap();
        let crop = Crop {
            x: 2,
            y: 3,
            width: 10,
            height: 12,
        };
        export_image(&source, &destination, Some(crop), 50, false).unwrap();
        assert_eq!(image::image_dimensions(&destination).unwrap(), (5, 6));
        assert_eq!(image::image_dimensions(&source).unwrap(), (20, 16));
        assert_eq!(
            export_image(&source, &destination, None, 100, false),
            Err("exists")
        );
        assert_eq!(
            export_image(&source, &source, None, 100, false),
            Err("exists")
        );
        assert_eq!(
            export_image(&source, &destination, None, 100, true),
            Err("saveFailed")
        );
        export_image(&source, &source, Some(crop), 75, true).unwrap();
        assert_eq!(image::image_dimensions(&source).unwrap(), (7, 9));
    }
}

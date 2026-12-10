use std::{ffi::OsStr, os::windows::ffi::OsStrExt};

use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;
use tokio::sync::oneshot;
use webview2_com::{
    Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
    PrintToPdfCompletedHandler,
};
use windows::core::{Interface, PCWSTR};

#[tauri::command]
pub async fn chat_export_pdf(window: WebviewWindow, title: String) -> Result<bool, &'static str> {
    if window.label() != "main" {
        return Err("unavailable");
    }
    let (picked, selection) = oneshot::channel();
    window
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .set_file_name("rabi.pdf")
        .add_filter("PDF", &["pdf"])
        .save_file(move |file| {
            let _ = picked.send(file);
        });
    let Some(file) = selection.await.map_err(|_| "pdfExport")? else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|_| "pdfExport")?;
    if !path
        .extension()
        .and_then(OsStr::to_str)
        .is_some_and(|extension| extension.eq_ignore_ascii_case("pdf"))
    {
        return Err("pdfExport");
    }
    // Print beside the destination and replace it only after printing succeeds.
    let temporary = tempfile::Builder::new()
        .prefix(".rabi-")
        .suffix(".pdf")
        .tempfile_in(path.parent().ok_or("pdfExport")?)
        .map_err(|_| "pdfExport")?
        .into_temp_path();
    let print_path: Vec<u16> = temporary.as_os_str().encode_wide().chain([0]).collect();
    let (done, result) = oneshot::channel();
    window
        .with_webview(move |webview| unsafe {
            // WebView2 objects and their completion handlers belong to the UI thread.
            // If startup fails, dropping the handler closes the result channel.
            let start = || -> windows::core::Result<()> {
                let view = webview
                    .controller()
                    .CoreWebView2()?
                    .cast::<ICoreWebView2_7>()?;
                let settings = webview
                    .environment()
                    .cast::<ICoreWebView2Environment6>()?
                    .CreatePrintSettings()?;
                settings.SetShouldPrintHeaderAndFooter(false)?;
                settings.SetShouldPrintBackgrounds(true)?;
                let handler =
                    PrintToPdfCompletedHandler::create(Box::new(move |status, success| {
                        let _ = done.send(status.is_ok() && success);
                        Ok(())
                    }));
                view.PrintToPdf(PCWSTR(print_path.as_ptr()), &settings, &handler)
            };
            if let Err(error) = start() {
                eprintln!("Rabi PDF export: {error}");
            }
        })
        .map_err(|_| "pdfExport")?;
    match result.await {
        Ok(true) => {
            temporary.persist(path).map_err(|_| "pdfExport")?;
            Ok(true)
        }
        _ => Err("pdfExport"),
    }
}

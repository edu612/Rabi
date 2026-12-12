# Rabi en Microsoft Store

## Identidad del producto

Reserva Rabi en Microsoft Partner Center y copia los valores de **Package/Identity/Name**, **Package/Identity/Publisher** y **PublisherDisplayName** de la página de identidad del producto. El paquete para subir a la tienda se debe generar con esos valores.

Desde la raíz del proyecto, usa PowerShell 7 con Bun, Rust, las herramientas de C++ y el SDK de Windows instalados.

```powershell
./installer/store/build.ps1 -IdentityName '<Name>' -Publisher '<Publisher>' -PublisherDisplayName '<PublisherDisplayName>' -Output '<ruta>/Rabi-x64.msix'
```

La variante `-Preview` usa una identidad de prueba para validar el contenido del paquete. La versión de la tienda recibe actualizaciones desde Microsoft Store. El instalador de GitHub conserva su propio canal.

## Texto para la ficha en español

**Nombre** · Rabi

**Descripción** · Rabi reúne el reproductor, la agenda, las notificaciones y los controles rápidos de Windows en una isla que puedes poner al borde superior o dejar flotante. Guarda archivos y texto en el Estante, lee texto de tus capturas, convierte PDF e imágenes o envía un archivo a otro dispositivo de tu red con un código QR.

Rabi incluye un chat opcional con respuestas generadas en tiempo real por IA de OpenAI. El chat y Google Calendar requieren su propia cuenta o configuración. Los avisos de otras apps requieren permiso de Windows.

**Categoría sugerida** · Utilidades y herramientas

**Precio** · Gratis

**Política de privacidad** · https://github.com/edu612/Rabi/blob/main/PRIVACY.md

**Soporte** · https://github.com/edu612/Rabi/issues

**Justificación de permisos** · Rabi es una aplicación Win32 de escritorio que usa el área de notificación, ventanas superpuestas y controles de audio y dispositivos. Solicita permiso de Windows antes de leer las notificaciones de otras aplicaciones. El inicio con Windows se puede activar o desactivar.


## Texto para la ficha en inglés

**Name** · Rabi

**Description** · Rabi brings Windows media controls, your calendar, notifications, and quick settings into a compact desktop island that can sit at the top edge of the screen or float below it. Use the Workspace Shelf to keep files and text handy, extract text from screenshots, convert PDFs and images, or send a file to a device on the same local network using a QR code.

Rabi includes an optional chat with live AI-generated responses from OpenAI. Chat and Google Calendar require separate account access or configuration. Windows permission is required to display notifications from other apps.

## Notas para la certificación

Launch Rabi from the Windows Start menu. Move the pointer to the upper center of the screen to open the desktop island. The quick controls, local calendar, and workspace tools are available without signing into an external service. Windows notification access is optional and is requested through Windows.

Rabi includes optional live generative AI powered by OpenAI. The chat requires a compatible OpenAI account. After receiving an AI reply, select “Report response” below it to open a public report form for the developer in the browser. The form does not receive the conversation or attachments automatically. Users can review and edit their report before posting it.

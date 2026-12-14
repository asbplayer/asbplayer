---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android e iOS {#mobile}

Aunque la experiencia de uso es más limitada que en un ordenador, es posible usar asbplayer en dispositivos Android e iOS.

## Sitio web {#website}

El <a href={project.urls.app}>sitio web</a> se puede usar tanto en Android como en iOS. En dispositivos móviles, la **interfaz superpuesta** aparece en la parte superior del vídeo cuando está en pausa, junto con gestos táctiles para controlar la reproducción y la búsqueda.

El sitio web también se puede instalar como aplicación web progresiva en la pantalla de inicio para usarlo sin conexión. Consulta [Instalar como aplicación (sin conexión)](./install-as-app.md#add-to-home-screen) para configurar la PWA.

:::note
Safari en iOS no admite identificadores persistentes para archivos locales (la API File System Access), por lo que **Restaurar última sesión** no puede volver a abrir automáticamente archivos de vídeo locales después de cerrar la aplicación. Cuando inicies una sesión nueva, vuelve a seleccionar el archivo de vídeo desde la aplicación Archivos.
:::

### Controles multimedia y reproducción en segundo plano {#media-controls}

El vídeo aparece en los controles multimedia de tu dispositivo, como la pantalla de bloqueo, el Centro de control en iOS o la notificación multimedia en Android, con su título y un fotograma del vídeo. Desde ahí puedes reproducir, pausar, desplazarte por la línea de tiempo y buscar hacia atrás o hacia adelante según el intervalo de [Búsqueda](../reference/settings.md#seek-interval-seconds) configurado. La reproducción continúa cuando cambias a otra aplicación o bloqueas la pantalla.

:::note
En iOS, la reproducción desde los controles multimedia mientras la aplicación está en segundo plano deja de funcionar cuando el vídeo lleva más de unos segundos en pausa, tanto si lo pausaste en la aplicación como desde los controles multimedia. Los controles multimedia muestran que se está reproduciendo, pero no hay sonido y el vídeo no avanza. Abre la aplicación, pausa y vuelve a reproducir para continuar. Es un [error de WebKit](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Imagen en imagen {#picture-in-picture}

Cuando el navegador lo admite, los controles inferiores muestran un botón **PiP** que mueve el vídeo a una ventana flotante para que puedas seguir viéndolo mientras usas otras aplicaciones.

### Gestos de vídeo {#video-gestures}

- **Un toque** en el vídeo (o en las bandas negras) alterna entre reproducir y pausar.
- **Dos toques a la izquierda o a la derecha** (en el 35 % exterior de la pantalla) retroceden o avanzan el intervalo de [Búsqueda](../reference/settings.md#seek-interval-seconds) configurado sin pausar la reproducción. Los toques rápidos adicionales en el mismo lado se acumulan de forma continua.
- **Desliza a la izquierda o a la derecha** para buscar el inicio del subtítulo anterior (deslizar a la izquierda) o siguiente (deslizar a la derecha).
- **Toca un subtítulo o una palabra** para mostrar las anotaciones al pasar el cursor (como lecturas que solo aparecen al pasar el cursor, ventanas emergentes con glosas, resaltados o subtítulos difuminados). Toca otra palabra para cambiar la selección, o vuelve a tocar o toca fuera del subtítulo para cerrar.
- **Arrastra la línea de tiempo** en los controles inferiores para desplazarte con una vista previa de la marca de tiempo en directo (la búsqueda se realiza al soltar).
- **Arrastra o cambia el tamaño de la máscara de desenfoque** con el tacto cuando esté activado el desenfoque de subtítulos incrustados.

### Interfaz móvil {#mobile-overlay}

La píldora de la interfaz móvil aparece en la parte superior del vídeo cuando la reproducción está en pausa (o durante la grabación).

- **Desliza hacia arriba o hacia abajo** sobre el indicador central para alternar entre tres modos:
    1. **Marca de tiempo actual** (`0:00`)
    2. **Desfase de subtítulos** (`±0.00`)
    3. **Velocidad de reproducción** (`×1.00`)
- **Toca el indicador de desfase o de velocidad de reproducción** para escribir un valor exacto.
- **Toca `<` o `>`** junto al indicador:
    - En el modo de **marca de tiempo**, busca el subtítulo anterior o siguiente (o el intervalo de [Búsqueda](../reference/settings.md#seek-interval-seconds) configurado si no hay subtítulos cargados).
    - En el modo de **desfase de subtítulos**, ajusta el desfase para alinear el subtítulo anterior o siguiente con la marca de tiempo actual.
    - En el modo de **velocidad de reproducción**, reduce o aumenta la velocidad según el [Paso de ajuste de velocidad de reproducción](../reference/settings.md#playback-speed-adjust-step) configurado.
- **Mantén pulsado `<` o `>`** para ajustar repetidamente el desfase de subtítulos en ±100 ms (en el modo de desfase) o la velocidad de reproducción según el [Paso de ajuste de velocidad de reproducción](../reference/settings.md#playback-speed-adjust-step) configurado (en el modo de velocidad).
- **Botones de acción** de la píldora:
    - **Minar / Grabar**: toca para minar el subtítulo actual (o iniciar/detener la grabación manual cuando no haya subtítulos cargados o mientras se graba). **Mantén pulsado** para abrir el menú de captura (**Iniciar grabación**, incluso si hay subtítulos cargados; **Copiar** el subtítulo actual; y **Captura de pantalla** para sustituir la captura de la última tarjeta minada por el fotograma actual).
    - **Subtítulos**: toca para activar o desactivar todos los subtítulos. Si hay varias pistas cargadas, **mantén pulsado** para activar o desactivar pistas de subtítulos de vídeo individuales.
    - **Modos de reproducción y recetas**: toca para cambiar de modo de reproducción y receta.
    - **Estado de palabra** (aparece después de tocar una palabra en una pista con [**Activar la recopilación de palabras desde los subtítulos**](../reference/settings.md#enable-word-collection-from-subtitles) activado): toca el icono de etiqueta para marcar el estado de la palabra o activar o desactivar **Ignorada**.

### Lista de subtítulos {#subtitle-list}

En orientación vertical, la lista de subtítulos aparece debajo del vídeo; en orientación horizontal, aparece junto al vídeo. En ambas orientaciones se puede activar o desactivar desde los controles de vídeo.

- **Toca un subtítulo** para buscarlo. Al tocar una palabra se muestran sus anotaciones. Con [**Activar la recopilación de palabras desde los subtítulos**](../reference/settings.md#enable-word-collection-from-subtitles) activado, también aparece un botón de etiqueta en la esquina para marcar su estado o activar o desactivar **Ignorada**. Mantén pulsado con un dedo para usar la selección de texto nativa (para Copiar o Buscar).
- **Mantén dos dedos** sobre una fila de subtítulos para activar el modo de selección múltiple; después, **toca otras filas** para seleccionarlas o quitar su selección mientras te desplazas con normalidad con un dedo. Toca **Minar** en la barra superior para minar el rango seleccionado, o toca **Cancelar** (o quita la selección de la última fila) para salir.
- **Arrastra con tres dedos** en cualquier parte de la lista de subtítulos (o arrastra su borde) para cambiar su tamaño (hacia arriba o abajo en orientación vertical, a la izquierda o derecha en horizontal). En vertical, al arrastrar se ajusta a la altura de la relación de aspecto, pero puedes continuar en ambos sentidos; en horizontal, la reducción se detiene cuando el vídeo queda alineado con la pantalla.
- **Mantén tres dedos** sobre la lista de subtítulos para abrir la barra de búsqueda **Buscar** (el equivalente táctil de `Ctrl+F` / `Cmd+F`).

## Conectarse a AnkiConnect y Yomitan en un PC {#connecting-to-pc}

En Android, puedes ejecutar [AnkiConnect Android](#anki-integration) directamente en tu dispositivo. Si eso no funciona, prefieres minar en Anki de escritorio, usas iOS o quieres usar la compatibilidad con [anotaciones](./annotation.md) mediante [yomitan-api](https://github.com/yomidevs/yomitan-api), puedes conectar asbplayer móvil a AnkiConnect y a `yomitan-api` ejecutados en tu PC.

La forma más sencilla y fiable de hacerlo es con [Tailscale](https://tailscale.com/). Es gratis para uso personal, funciona de forma consistente tanto en casa como fuera, proporciona HTTPS automáticamente y es mucho más seguro que exponer puertos locales directamente.

1. Instala e inicia sesión en [Tailscale](https://tailscale.com/) tanto en el PC como en el dispositivo móvil, y activa los certificados HTTPS en la consola de administración de Tailscale.
2. En el PC, expón AnkiConnect (`8765`) y, de forma opcional, `yomitan-api` (`19633`) mediante HTTPS en tu tailnet:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (para anotaciones)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. En el dispositivo móvil (con Tailscale conectado), abre los ajustes de asbplayer y establece [**URL de AnkiConnect**](../reference/settings.md#ankiconnect-url) y [**URL de Yomitan API**](../reference/settings.md#yomitan-api-url) en las URL `https://<machine>.<tailnet>.ts.net:8765` y `:19633` que muestra `tailscale serve`.
4. Configura Tailscale en el PC para que se ejecute en modo desatendido y siga funcionando automáticamente al iniciar el sistema. Ten en cuenta que **Anki** debe seguir abierto para AnkiConnect y que el **navegador de escritorio** debe estar ejecutándose para `yomitan-api`.

:::note
Conectarse directamente sin una herramienta como Tailscale (por ejemplo, mediante una IP de una LAN local) requiere configuración adicional, no funcionará de forma remota sin redireccionamiento de puertos y puede estar bloqueado por las reglas de contenido mixto del navegador, ya que el sitio web de asbplayer usa HTTPS.
:::

## Android {#android}

Las extensiones del navegador y AnkiConnect Android son específicos de los dispositivos Android.

### Extensión {#extension}

:::warning
**Faltan muchas funciones**: el **panel lateral**, las **capturas de pantalla** y la **interfaz WebSocket**. Consulta la sección de [compatibilidad](../compatibility.md#browsers-and-features) para ver una tabla con las funciones compatibles y no compatibles de cada navegador.
:::

Al igual que en el sitio web, la forma principal de interactuar con la extensión de asbplayer es mediante la **interfaz superpuesta**. No hay panel lateral, así que **los subtítulos se cargan seleccionando el botón de asbplayer en el menú de extensiones del navegador**. No es necesario usar un teclado (Bluetooth), pero puede resultar muy útil para quienes prefieren utilizar los [atajos de teclado](../reference/settings.md#keyboard-shortcuts) con la extensión.

A continuación se indican los navegadores Android en los que se puede instalar asbplayer.

#### Firefox para Android {#firefox-for-android}

Instala asbplayer desde la <a href={project.extension.firefoxAndroid.storeUrl}>página de AMO</a>. Firefox para Android tiene las mismas limitaciones que Firefox: no se puede grabar audio de transmisiones protegidas por DRM.

#### Edge Canary {#edge-canary}

Edge Canary es otro navegador móvil basado en Chromium que puede ejecutar extensiones. En el momento de escribir esto, asbplayer en Edge Canary no admite la grabación de audio.
Para instalar asbplayer en Edge Canary:

1. Descarga el archivo `crx` de asbplayer desde la <a href={`${project.urls.repo}/releases/latest`}>página de versiones</a>.
2. Si aún no lo has hecho, activa el modo de desarrollador en los ajustes de Edge Canary: ve a "Acerca de Microsoft Edge" y toca varias veces la cadena de la versión de compilación.
3. En **Opciones de desarrollador**, toca **Instalar extensión por crx** y selecciona el archivo `crx` que acabas de descargar.

#### Kiwi Browser (descontinuado) {#kiwi-browser-discontinued}

Kiwi Browser es un navegador móvil basado en Chromium que puede ejecutar extensiones. Sin embargo, su desarrollo se ha interrumpido y la única forma de instalarlo es desde la [página de GitHub](https://github.com/kiwibrowser/src.next/releases). Una vez instalado Kiwi Browser, puedes instalar asbplayer desde la <a href={project.extension.chrome.storeUrl}>tienda web</a> de Chrome.

### Integración con Anki {#anki-integration}

Instala [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) para integrar Anki localmente en el dispositivo, o consulta [Conectarse a AnkiConnect y Yomitan en un PC](#connecting-to-pc) si prefieres conectarte a Anki de escritorio.

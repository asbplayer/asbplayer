---
sidebar_position: 1
---

import project from '@site/src/project';

# ¿Qué es asbplayer? {#what-is-asbplayer}

## Un asistente para aprender idiomas {#a-language-learning-assistant}

**asbplayer** es un asistente para aprender idiomas que facilita el aprendizaje mediante vídeos con subtítulos. Su autor original lo creó para aprender japonés con [AJATT](https://tatsumoto-ren.github.io/blog/whats-ajatt.html). Después se popularizó en la comunidad de aprendizaje de japonés [Refold](https://refold.la/) como herramienta para el **minado de oraciones** y para trabajar con **subtítulos**. Sin embargo, las funciones de asbplayer siguen ampliándose. Con asbplayer puedes:

* **Crear fácilmente tarjetas multimedia de alta calidad** a partir de vídeos con subtítulos.
* **Cargar subtítulos seleccionables como texto en casi cualquier fuente de vídeo**, incluidas las fuentes en streaming. Puedes usar **subtítulos detectados automáticamente** en servicios populares como Netflix y YouTube, o tus propios **archivos de subtítulos**. Un algoritmo genérico alternativo permite a asbplayer detectar subtítulos en el 85 % de los demás servicios de streaming.
* **Avanzar por los subtítulos** con una **lista de subtítulos navegable**.
* **Usar [atajos de teclado](./reference/settings.md#keyboard-shortcuts) personalizables** para acceder a la mayoría de las funciones de asbplayer.
* **Optimizar el aprendizaje de idiomas** con **modos de reproducción** como:
    * **Reproducción condensada**: omite las secciones del vídeo sin subtítulos.
    * **Avance rápido**: avanza rápidamente por las secciones del vídeo sin subtítulos.
    * **Pausa automática**: pausa automáticamente al principio o al final de cada subtítulo.
    * **Repetición**: repite los subtítulos automáticamente de forma indefinida o un número determinado de veces.
* **Usar [recetas](./guides/recipes.md) personalizables** para crear e importar ajustes preestablecidos de inmersión con las completas funciones de reproducción de asbplayer.
* **Integrarse con extensiones externas del navegador** mediante la [API externa](./reference/external-api.md) de la extensión.
* **Anotar subtítulos** con herramientas como [Yomitan](https://yomitan.wiki/):
    * **Estilo de palabras** (color, subrayado, contorno, etc.) según su estado (sin recopilar, desconocido, en aprendizaje, etc.), sincronizado desde Anki o WaniKani, o guardado localmente en asbplayer.
    * **Anotaciones de lectura** para mostrar la lectura encima de cada palabra o según su estado.
    * **Anotaciones de acento**, como el acento tonal.
    * **Anotaciones de frecuencia** para mostrar debajo de cada palabra su frecuencia basada en el rango o según su estado.
    * **Anotaciones de glosario** con una breve definición o explicación de cada palabra.
    * **Estadísticas y comprensión** de las palabras que conoces en el contenido actual.
    * **Reproducción adaptativa** que usa los **modos de reproducción** y los datos de las anotaciones para optimizar tu aprendizaje.
    * **Explorador de palabras** para administrar las palabras locales y ver las sincronizadas desde fuentes externas.
    * ¡Muchas más funciones en próximas versiones! Algunas de las previstas son:
        * **Creación automática de tarjetas** para palabras sin recopilar, desconocidas o en aprendizaje.
        * **Creación avanzada de tarjetas de Anki** de alta calidad a partir de subtítulos anotados.
        * **Estadísticas y comprensión** de las palabras que conoces en distintos contenidos.

## Un sitio web y una extensión del navegador {#a-website-and-browser-extension}

Para que asbplayer esté disponible para el mayor número de personas, existe en dos formatos: un <a href={project.urls.app}>sitio web</a> que funciona con archivos de vídeo locales y una <a href={project.extension.chrome.storeUrl}>extensión del navegador</a> que funciona con vídeos en streaming. No hace falta usar uno para utilizar el otro, aunque juntos ofrecen una experiencia de uso más fluida.

## ¿Por qué usar asbplayer? {#why-use-asbplayer}

- Quieres ver vídeos con subtítulos cuyo texto se pueda seleccionar.
- Quieres crear tarjetas multimedia de alta calidad a partir de vídeos y subtítulos.
- Usas fuentes de vídeo poco conocidas que otras herramientas similares no admiten.
- Tienes cierta soltura con las herramientas digitales. Es probable que necesites combinar asbplayer con otras herramientas, como una aplicación de diccionario, para contar con un conjunto completo de recursos de aprendizaje.
- No quieres pagar. asbplayer es gratuito y de código abierto.

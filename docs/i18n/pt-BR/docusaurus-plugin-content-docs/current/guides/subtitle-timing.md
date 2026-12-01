---
sidebar_position: 2
---

import Video from '@site/src/components/Video';

# Sincronização de legendas {#subtitle-timing}

Muitas vezes, os arquivos de legenda não ficam sincronizados com a fonte de vídeo em que são carregados. Para corrigir isso, o asbplayer oferece maneiras de ajustar manualmente a sincronização das legendas.

## Atalhos de teclado {#keyboard-shortcuts}

A maneira mais rápida de corrigir a sincronização das legendas é usar os [atalhos de teclado para atraso das legendas](../reference/settings.md#subtitle-offset-keyboard-shortcuts). Há dois conjuntos de atalhos para ajustar o atraso das legendas:

- `Ctrl + Left/Right` ou `Shift + Left/Right`: alinhe o horário atual à legenda anterior ou seguinte.
- `Ctrl + Shift + Left/Right`: mova o horário atual `100ms` para trás ou para frente.

Na maioria das vezes, o ajuste do atraso correto é assim:

1. Espere uma personagem começar a falar.
2. Pressione `Ctrl + Left/Right` até a legenda correspondente à fala aparecer na tela.
3. Pressione `Ctrl + Shift + Right/Left` até a legenda ficar perfeitamente sincronizada com a fala.

## Interface sobreposta {#overlay-ui}

A interface sobreposta oferece botões com as mesmas funções dos atalhos de teclado acima.

1. Role até o controle **do meio** na seção mais à direita.
2. Clique no botão esquerdo ou direito para alinhar a legenda anterior ou seguinte ao horário atual.
3. Clique e **segure** o botão esquerdo ou direito para mover o horário atual `100ms` para trás ou para frente.

<Video src="/video/generated/overlay-ui.mp4" width={392} />

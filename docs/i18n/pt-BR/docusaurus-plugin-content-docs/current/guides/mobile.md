---
sidebar_position: 7.5
---

import project from '@site/src/project';

# Android e iOS {#mobile}

Embora a experiência de uso seja mais limitada do que no computador, é possível usar o asbplayer em dispositivos Android e iOS.

## Site {#website}

O <a href={project.urls.app}>site</a> pode ser usado tanto no Android quanto no iOS. Em dispositivos móveis, a **interface sobreposta** é exibida na parte superior do vídeo quando pausado, junto com gestos de toque para reprodução e busca.

O site também pode ser instalado na tela inicial como um aplicativo web progressivo para uso offline. Consulte [Instalar como aplicativo (offline)](./install-as-app.md#add-to-home-screen) para configurar a PWA.

:::note
O Safari no iOS não oferece suporte a referências persistentes a arquivos locais (a File System Access API), então **Restaurar última sessão** não pode reabrir automaticamente arquivos de vídeo locais após o fechamento do aplicativo. Selecione novamente o arquivo de vídeo pelo app Arquivos ao iniciar uma nova sessão.
:::

### Controles de mídia e reprodução em segundo plano {#media-controls}

O vídeo aparece nos controles de mídia do dispositivo, como a tela de bloqueio, a Central de Controle no iOS ou a notificação de mídia no Android, mostrando o título e um quadro do vídeo. A partir daí, você pode reproduzir, pausar, navegar pela linha do tempo e buscar para trás ou para frente conforme o intervalo de [busca](../reference/settings.md#seek-interval-seconds) configurado. A reprodução continua quando você troca para outro aplicativo ou bloqueia a tela.

:::note
No iOS, a reprodução pelos controles de mídia com o aplicativo em segundo plano não funciona quando o vídeo fica em pausa por mais de alguns segundos, seja você pausado no aplicativo ou nos controles de mídia. Os controles de mídia mostram que está reproduzindo, mas não há som e o vídeo não avança. Abra o aplicativo, pause e reproduza novamente para continuar. Este é um [bug do WebKit](https://bugs.webkit.org/show_bug.cgi?id=243258).
:::

### Picture-in-picture {#picture-in-picture}

Quando o navegador oferece suporte, os controles inferiores mostram um botão **PiP** que move o vídeo para uma janela flutuante, para você continuar assistindo enquanto usa outros aplicativos.

### Gestos de vídeo {#video-gestures}

- **Toque uma vez** no vídeo (ou na área das barras pretas) para alternar entre reproduzir e pausar.
- **Toque duas vezes à esquerda ou à direita** (nos 35% externos da tela) para retroceder ou avançar pelo intervalo de [busca](../reference/settings.md#seek-interval-seconds) configurado sem pausar a reprodução. Toques rápidos adicionais no mesmo lado se acumulam continuamente.
- **Deslize para a esquerda ou para a direita** para buscar o início da legenda anterior (deslize para a esquerda) ou seguinte (deslize para a direita).
- **Toque em uma legenda ou palavra** para exibir as anotações ao passar o cursor (como leituras exibidas somente ao passar o cursor, pop-ups de glossário, destaques ou legendas desfocadas). Toque em outra palavra para alternar ou toque novamente ou fora da legenda para fechar.
- **Arraste a linha do tempo** nos controles inferiores para navegar com uma prévia do horário em tempo real (a busca acontece ao soltar).
- **Arraste ou redimensione a máscara de desfoque** com o toque quando o desfoque de legendas embutidas estiver ativado.

### Interface móvel {#mobile-overlay}

A cápsula da interface móvel aparece na parte superior do vídeo sempre que a reprodução é pausada (ou durante a gravação).

- **Deslize para cima ou para baixo** no indicador central para alternar entre três modos:
    1. **Horário atual** (`0:00`)
    2. **Deslocamento das legendas** (`±0.00`)
    3. **Velocidade de reprodução** (`×1.00`)
- **Toque no indicador de deslocamento ou velocidade de reprodução** para digitar um valor exato.
- **Toque em `<` ou `>`** ao lado do indicador:
    - No modo **horário**, busca a legenda anterior ou seguinte (ou pelo intervalo de [busca](../reference/settings.md#seek-interval-seconds) configurado quando nenhuma legenda estiver carregada).
    - No modo **deslocamento das legendas**, ajusta o deslocamento para alinhar a legenda anterior ou seguinte ao horário atual.
    - No modo **velocidade de reprodução**, reduz ou aumenta a velocidade pelo [incremento de ajuste da velocidade de reprodução](../reference/settings.md#playback-speed-adjust-step) configurado.
- **Mantenha `<` ou `>` pressionado** para ajustar repetidamente o deslocamento das legendas em ±100 ms (no modo de deslocamento) ou a velocidade de reprodução pelo [incremento de ajuste da velocidade de reprodução](../reference/settings.md#playback-speed-adjust-step) configurado (no modo de velocidade).
- **Botões de ação** na cápsula:
    - **Minerar / Gravar**: toque para minerar a legenda atual (ou iniciar/parar a gravação manual quando não houver legendas carregadas ou durante a gravação). **Mantenha pressionado** para abrir o menu de captura (**Iniciar gravação**, mesmo com legendas carregadas, **Copiar** a legenda atual e **Captura de tela** para substituir a captura de tela do último cartão minerado pelo quadro atual).
    - **Legendas**: toque para ativar ou desativar todas as legendas. Quando várias faixas de legenda estiverem carregadas, **mantenha pressionado** para ativar ou desativar faixas de legenda de vídeo individualmente.
    - **Modos de reprodução e receitas**: toque para alternar entre modos de reprodução e receitas.
    - **Status da palavra** (aparece após tocar em uma palavra em uma faixa com [**Ativar a coleta de palavras das legendas**](../reference/settings.md#enable-word-collection-from-subtitles) ativado): toque no ícone da etiqueta para definir o status da palavra ou ativar/desativar **Ignorado**.

### Lista de legendas {#subtitle-list}

No modo retrato, a lista de legendas fica abaixo do vídeo; no modo paisagem, ao lado dele. Em ambas as orientações, é possível ativá-la ou desativá-la nos controles do vídeo.

- **Toque em uma legenda** para buscá-la. Ao tocar em uma palavra, suas anotações são exibidas. Com [**Ativar a coleta de palavras das legendas**](../reference/settings.md#enable-word-collection-from-subtitles) ativado, também aparece um botão de etiqueta no canto para definir o status ou ativar/desativar **Ignorado**. Um toque longo com um dedo mantém a seleção de texto nativa (para Copiar ou Pesquisar).
- **Segure dois dedos** sobre uma linha de legenda para entrar no modo de seleção múltipla e, em seguida, **toque em outras linhas** para selecioná-las ou desmarcá-las enquanto rola normalmente com um dedo. Toque em **Minerar** na barra superior para minerar o intervalo selecionado em conjunto ou em **Cancelar** (ou desmarque a última linha) para sair.
- **Arraste com três dedos** em qualquer lugar da lista de legendas (ou arraste sua borda) para redimensioná-la (para cima ou para baixo no retrato, para a esquerda ou direita na paisagem). No retrato, o arrasto encaixa a lista na altura proporcional ao vídeo, mas ainda permite ajustá-la em qualquer direção; na paisagem, ela para de encolher quando o vídeo fica alinhado à tela.
- **Segure três dedos** na lista de legendas para abrir a barra de pesquisa **Buscar** (o equivalente ao toque de `Ctrl+F` / `Cmd+F`).

## Conectar ao AnkiConnect e ao Yomitan em um PC {#connecting-to-pc}

No Android, você pode executar o [AnkiConnect Android](#anki-integration) diretamente no dispositivo. Se isso não funcionar, se preferir minerar para o Anki no computador, se estiver no iOS ou se quiser o suporte a [anotações](./annotation.md) pelo [yomitan-api](https://github.com/yomidevs/yomitan-api), conecte o asbplayer móvel ao AnkiConnect e ao `yomitan-api` em execução no PC.

A maneira mais fácil e confiável de fazer isso é com o [Tailscale](https://tailscale.com/). Ele é gratuito para uso pessoal, funciona de forma consistente em casa e remotamente, fornece HTTPS automaticamente e é muito mais seguro do que expor portas locais diretamente.

1. Instale e entre no [Tailscale](https://tailscale.com/) no PC e no dispositivo móvel e ative os certificados HTTPS no console de administração do Tailscale.
2. No PC, exponha o AnkiConnect (`8765`) e, opcionalmente, o `yomitan-api` (`19633`) por HTTPS na sua tailnet:

    ```bash
    # AnkiConnect
    tailscale serve --bg --https=8765 http://127.0.0.1:8765

    # yomitan-api (para anotações)
    tailscale serve --bg --https=19633 http://127.0.0.1:19633
    ```

3. No dispositivo móvel (com o Tailscale conectado), abra as configurações do asbplayer e defina [**URL do AnkiConnect**](../reference/settings.md#ankiconnect-url) e [**URL da API do Yomitan**](../reference/settings.md#yomitan-api-url) como as URLs `https://<machine>.<tailnet>.ts.net:8765` e `:19633` exibidas pelo `tailscale serve`.
4. Configure o Tailscale no PC para executar em modo autônomo, assim ele continuará servindo automaticamente na inicialização. Lembre-se de que o **Anki** precisa permanecer aberto para o AnkiConnect e o **navegador do computador** precisa estar em execução para o `yomitan-api`.

:::note
Conectar diretamente sem uma ferramenta como o Tailscale (por exemplo, usando um IP de rede local) exige configuração adicional, não funciona remotamente sem encaminhamento de portas e pode ser bloqueado pelas regras de conteúdo misto do navegador, já que o site do asbplayer usa HTTPS.
:::

## Android {#android}

Extensões de navegador e AnkiConnect Android são específicos para dispositivos Android.

### Extensão {#extension}

:::warning
**Vários recursos estão ausentes**: o **painel lateral**, as **capturas de tela** e a **interface WebSocket**. Consulte a seção [compatibilidade](../compatibility.md#browsers-and-features) para ver uma tabela dos recursos compatíveis e incompatíveis em cada navegador.
:::

Assim como no site, a principal forma de interagir com a extensão do asbplayer é pela **interface sobreposta**. O painel lateral não está disponível, então **as legendas são carregadas selecionando o botão do asbplayer no menu de extensões do navegador**. Um teclado (Bluetooth) não é necessário, mas pode ser muito útil para quem prefere usar os [atalhos de teclado](../reference/settings.md#keyboard-shortcuts) com a extensão.

Abaixo estão os navegadores Android nos quais o asbplayer pode ser instalado.

#### Firefox para Android {#firefox-for-android}

Instale o asbplayer pela <a href={project.extension.firefoxAndroid.storeUrl}>página da AMO</a>. O Firefox para Android tem as mesmas limitações do Firefox: não é possível gravar áudio de transmissões protegidas por DRM.

#### Edge Canary {#edge-canary}

O Edge Canary é outro navegador móvel baseado no Chromium que executa extensões. Até a data desta publicação, o asbplayer no Edge Canary não oferece suporte à gravação de áudio.
Para instalar o asbplayer no Edge Canary:

1. Baixe o arquivo `crx` do asbplayer pela <a href={`${project.urls.repo}/releases/latest`}>página de lançamentos</a>.
2. Se ainda não estiver ativado, habilite o modo de desenvolvedor nas configurações do Edge Canary acessando "Sobre o Microsoft Edge" e tocando várias vezes na sequência da versão da compilação.
3. Em **Opções do desenvolvedor**, toque em **Instalação de extensão por crx** e selecione o arquivo `crx` que você acabou de baixar.

#### Kiwi Browser (descontinuado) {#kiwi-browser-discontinued}

O Kiwi Browser é um navegador móvel baseado no Chromium que executa extensões. Porém, seu desenvolvimento foi descontinuado e a única forma de instalá-lo é pela [página do GitHub](https://github.com/kiwibrowser/src.next/releases). Depois de instalar o Kiwi Browser, instale o asbplayer pela <a href={project.extension.chrome.storeUrl}>Chrome Web Store</a>.

### Integração com o Anki {#anki-integration}

Instale o [AnkiConnect Android](https://github.com/KamWithK/AnkiconnectAndroid) para integrar o Anki localmente no dispositivo ou consulte [Conectar ao AnkiConnect e ao Yomitan em um PC](#connecting-to-pc) se preferir se conectar ao Anki do computador.

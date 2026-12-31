---
sidebar_position: 1
---

import project from '@site/src/project';

# O que é o asbplayer? {#what-is-asbplayer}

## Um assistente para aprender idiomas {#a-language-learning-assistant}

**asbplayer** é um assistente para aprender idiomas que facilita o aprendizado por meio de vídeos legendados. Seu autor original o criou para ajudar a si mesmo a aprender japonês usando o [AJATT](https://tatsumoto-ren.github.io/blog/whats-ajatt.html). Depois, ele se popularizou na comunidade de aprendizado de japonês [Refold](https://refold.la/) como uma ferramenta de **mineração de frases** e **legendas**. O conjunto de recursos do asbplayer está sempre crescendo. Com o asbplayer, você pode:

- **Crie cartões de memorização multimídia de alta qualidade** a partir de vídeos legendados.
- **Carregue legendas com texto selecionável na maioria das fontes de vídeo**, incluindo vídeos em streaming. Você pode usar **legendas detectadas automaticamente** em serviços populares como Netflix e YouTube ou seus próprios **arquivos de legenda**. Um algoritmo genérico de detecção de legendas permite que o asbplayer as detecte em 85% dos demais serviços de streaming.
- **Avance pelas legendas** usando uma **lista de legendas navegável**.
- **Use [atalhos de teclado](./reference/settings.md#keyboard-shortcuts) personalizáveis** para acessar a maioria dos recursos do asbplayer.
- **Otimize o aprendizado de idiomas** com **modos de reprodução** como:
    - **Reprodução condensada**: pule trechos do vídeo sem legendas.
    - **Reprodução de avanço rápido**: avance rapidamente pelos trechos do vídeo sem legendas.
    - **Pausa automática**: pause automaticamente no início ou no fim de cada legenda.
    - **Repetir**: repita as legendas automaticamente por tempo indeterminado ou por um número definido de vezes.
- **Use [receitas](./guides/recipes.md) personalizáveis** para criar e importar predefinições de imersão com os recursos de reprodução do asbplayer.
- **Integre-se com extensões externas de navegador** por meio da [API externa](./reference/external-api.md) da extensão.
- **Anote as legendas** com a ajuda de ferramentas como o [Yomitan](https://yomitan.wiki/)
    - **Estilização de palavras** (cor, sublinhado, contorno etc.) com base no estado da palavra (não coletada, desconhecida, em aprendizado etc.), sincronizado do Anki e do WaniKani e/ou registrado localmente no asbplayer.
    - **Anotação de leitura** para exibir a leitura acima de cada palavra ou com base no estado.
    - **Anotação de acento**, como o acento tonal.
    - **Anotação de frequência** para exibir abaixo de cada palavra a frequência baseada na classificação ou no estado.
    - **Anotação de glossário** para exibir uma definição ou explicação breve da palavra.
    - **Estatísticas e compreensão** das palavras que você conhece no conteúdo atual.
    - **Reprodução adaptativa** que usa **modos de reprodução** e dados de anotação para otimizar sua experiência de aprendizado.
    - **Navegador de palavras** para gerenciar palavras locais e visualizar palavras sincronizadas de fontes externas.
    - Muitos outros recursos estão previstos para versões futuras! Alguns dos recursos planejados incluem:
        - **Mineração automática** de palavras não coletadas, desconhecidas ou em aprendizado.
        - **Criação avançada de cartões do Anki** para gerar cartões de alta qualidade a partir de legendas anotadas.
        - **Estatísticas e compreensão** das palavras que você conhece em diferentes conteúdos.

## Um site e uma extensão para navegador {#a-website-and-browser-extension}

Para tornar o asbplayer o mais acessível possível, ele está disponível em duas formas: um <a href={project.urls.app}>site</a>, que funciona com arquivos de vídeo locais, e uma <a href={project.extension.chrome.storeUrl}>extensão para navegador</a>, que funciona com vídeos em streaming. Não é necessário usar um para utilizar o outro, mas eles funcionam juntos para tornar a experiência com o asbplayer mais integrada.

## Por que usar o asbplayer? {#why-use-asbplayer}

- Você quer assistir a vídeos com legendas cujo texto possa ser selecionado.
- Você quer criar cartões de memorização multimídia de alta qualidade a partir de vídeos e legendas.
- As fontes de vídeo que você usa são pouco conhecidas e não têm suporte em ferramentas semelhantes.
- Você tem alguma familiaridade com ferramentas. Para ter um conjunto completo de recursos para aprender idiomas, provavelmente precisará combinar o asbplayer com outras ferramentas, como um aplicativo de dicionário.
- Você não quer pagar. O asbplayer é gratuito e de código aberto.

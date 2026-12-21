<p align="center">
  <img src="./src/Assets/4game_icon.ico" width="96" height="96" alt="">
</p>

<h1 align="center">L2 Toolkit</h1>

<p align="center">
  <strong>Ferramentas desktop para preparar dados de Lineage 2 para o servidor.</strong><br>
  Gere XML de portas a partir do UnrealEd, converta geodata e adapte dados Live (166) do Fafurion para o Classic.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Plataformas-Windows%20%7C%20macOS%20%7C%20Linux-356FA3?style=flat-square" alt="Plataformas: Windows, macOS e Linux">
  <img src="https://img.shields.io/badge/C%23-.NET%2010-512BD4?style=flat-square" alt="C# com .NET 10">
  <img src="https://img.shields.io/badge/Avalonia%20UI-11.2-8B44AC?style=flat-square" alt="Avalonia UI 11.2">
</p>

<p align="center">
  <a href="https://github.com/majestic-world/Toolkit/releases/latest"><strong>Baixar para Windows</strong></a> ·
  <a href="#documentação">Documentação</a> ·
  <a href="https://github.com/majestic-world/Toolkit/releases">Histórico de versões</a>
</p>

<br>

<p align="center">
  <img src="./assets/image.png" width="90%" alt="Gerador de portas do L2 Toolkit, com campos para dados do UnrealEd e XML gerado">
</p>

## Documentação

- [Guia do aplicativo](./docs/index.html): abra o HTML no navegador para consultar a configuração dos assets Classic e os fluxos de Live Data (166) e de conversão de geodata.
- [Referência de engenharia](./docs/agents/l2toolkit-engineering.md): estrutura do projeto, localização e formatos de dados.

A interface abre em português (Brasil). Para mudar para inglês sem reiniciar, use **Configurações → APLICATIVO → Idioma**.

## Build

Para executar em desenvolvimento, use o SDK do .NET 10. Na raiz do repositório, rode `make run` ou, sem GNU Make:

```sh
dotnet run --project src
```

Os binários de desenvolvimento ficam em `build/Debug/`.

Para publicar, instale também Node.js 20 ou mais recente, GNU Make (para os alvos `make`) e as [ferramentas do Native AOT](https://learn.microsoft.com/pt-br/dotnet/core/deploying/native-aot/) do sistema de destino. O Native AOT não compila entre sistemas operacionais.

```sh
make build   # Windows
make macos   # macOS: gera o L2 Toolkit.app com assinatura ad hoc
make linux   # Linux
```

A publicação padrão fica em `build/Release/<rid>/publish/` e os logs em `build/logs/<rid>/`. O build usa a arquitetura do sistema por padrão; para escolher outra, rode `node scripts/build.mjs --architecture x64` ou `--architecture arm64`.

- **Instalador do Windows (x64):** com Inno Setup 6, rode `make dist`. O arquivo fica em `Setup/L2 Toolkit Installer.exe`.
- **Imagem de disco do macOS:** instale `create-dmg` (`brew install create-dmg`) e rode `node scripts/build.mjs --platform macos --installer`. O `L2 Toolkit.dmg` fica na pasta de publicação.

Para lançar uma versão, atualize `APP_VERSION` no `.env` (acima da release mais recente), faça commit na `main` e envie ao `origin`. Depois, com o [GitHub CLI](https://cli.github.com/) autenticado (`gh auth login`) e permissão de escrita no repositório:

```sh
make deploy-preview   # gera o instalador e mostra tag, anexo, tamanho, SHA-256 e URL; não publica nem exige gh
make deploy           # publica a release <APP_VERSION> como Latest
```

O `make deploy` exige a `main` limpa e igual a `origin/main`, uma tag nova e uma versão acima da Latest. Ele roda `make dist`, confere a versão do instalador, cria um rascunho com o anexo `L2.Toolkit.Installer.exe`, compara tamanho e SHA-256 no GitHub e só então publica a release como Latest. Se algo falhar depois do envio, o rascunho fica em [Releases](https://github.com/majestic-world/Toolkit/releases) sem alcançar os apps instalados: apague-o e rode `make deploy` de novo.

O app exibe as notas da release e, no Windows, baixa e abre o instalador só após confirmação.

## Licença

[MIT](./LICENSE). Desenvolvido por **Mk**.

<p align="center">
  <img src="./src/Assets/4game_icon.ico" width="96" height="96" alt="">
</p>

<h1 align="center">L2 Toolkit</h1>

<p align="center">
  Ferramentas desktop para preparar dados de Lineage 2 para o servidor: XML de portas do UnrealEd, conversão de geodata e dados Live (166) do Fafurion para o Classic.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Plataformas-Windows%20%7C%20macOS%20%7C%20Linux-356FA3?style=flat-square" alt="Plataformas: Windows, macOS e Linux">
  <img src="https://img.shields.io/badge/C%23-.NET%2010-512BD4?style=flat-square" alt="C# com .NET 10">
  <img src="https://img.shields.io/badge/Avalonia%20UI-11.2-8B44AC?style=flat-square" alt="Avalonia UI 11.2">
</p>

<p align="center">
  <a href="https://github.com/majestic-world/Toolkit/releases/latest"><strong>Baixar para Windows</strong></a> ·
  <a href="https://github.com/majestic-world/Toolkit/releases">Versões</a>
</p>

<p align="center">
  <img src="./assets/image.png" width="90%" alt="Gerador de portas do L2 Toolkit, com campos para dados do UnrealEd e XML gerado">
</p>

## Documentação

- [Guia do aplicativo](./docs/index.html): assets Classic, Live Data (166) e geodata.
- [Referência de engenharia](./docs/agents/l2toolkit-engineering.md): estrutura, localização e formatos de dados.

Idioma (pt-BR ou inglês) e tema em **Configurações → APLICATIVO**, sem reiniciar.

## Desenvolvimento

Requer o SDK do .NET 10.

```sh
make run   # ou: dotnet run --project src
```

Saída em **build/Debug/**.

## Publicação

Requer também Node.js 20+, GNU Make e as [ferramentas do Native AOT](https://learn.microsoft.com/pt-br/dotnet/core/deploying/native-aot/). Cada sistema compila só para si mesmo.

```sh
make build   # Windows
make macos   # macOS (.app com assinatura ad hoc)
make linux   # Linux
make dist    # instalador do Windows x64 (Inno Setup 6) em Setup/L2 Toolkit Installer.exe
```

Saída em **build/Release/\<rid\>/publish/**, logs em **build/logs/\<rid\>/**. Outra arquitetura: **node scripts/build.mjs --architecture x64|arm64**. DMG do macOS: **brew install create-dmg** e **node scripts/build.mjs --platform macos --installer**.

## Release

1. Suba **APP_VERSION** no **.env** acima da última release, faça commit na **main** e envie ao **origin**.
2. Com o [GitHub CLI](https://cli.github.com/) autenticado e permissão de escrita:

```sh
make deploy-preview   # gera o instalador e mostra tag, anexo, tamanho e SHA-256; não publica
make deploy           # publica a release <APP_VERSION> como Latest
```

O **make deploy** exige **main** limpa e igual a **origin/main**, tag nova e versão acima da Latest. Ele envia o instalador como rascunho, confere tamanho e SHA-256 e só então publica. Se falhar no meio, apague o rascunho em [Releases](https://github.com/majestic-world/Toolkit/releases) e rode de novo; os apps instalados não o veem.

Os apps instalados mostram as notas da nova versão e, no Windows, baixam e abrem o instalador só após confirmação.

## Licença

[MIT](./LICENSE). Desenvolvido por **Mk**.

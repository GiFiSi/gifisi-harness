<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/banner-light.svg">
    <img alt="gifisi-harness: one router picks a playbook, skills load on demand, the work ends at a done predicate" src="docs/assets/banner-dark.svg" width="100%">
  </picture>
</p>

[English](README.md) · **Português (Brasil)**

[![CI](https://github.com/GiFiSi/gifisi-harness/actions/workflows/ci.yml/badge.svg)](https://github.com/GiFiSi/gifisi-harness/actions/workflows/ci.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
[![Node 18+](https://img.shields.io/badge/node-18%2B-339933.svg)](docs/setup.md)

Um roteador sempre ativo, 22 playbooks e skills sob demanda: um harness de engenharia para agentes de código no Claude Code, no Codex, no Gemini CLI, no Cursor e no Copilot.

O roteador tem menos de 150 linhas e é a única coisa carregada no início da sessão. Ele classifica cada pedido e escolhe um playbook; o agente só abre playbooks, skills e princípios quando um passo precisa deles. Você nunca digita um comando com barra.

Áreas além de software, como revisar o seu próprio servidor, são *packs* em `core/packs/`. Você nunca escolhe um: o hook escolhe pelo seu pedido. Veja [docs/architecture.md](docs/architecture.md#area-packs).

O projeto junta dois projetos MIT: os playbooks, princípios e skills do [pstack, de Lauren Tan](https://github.com/cursor/plugins/tree/main/pstack), e a preparação da máquina, o bootstrap, a adoção de projetos, a organização dos docs e os portões de qualidade do [Vibe Coding Toolkit, de Matheus Gomes](https://github.com/soumatheusgomes/vibe-coding-toolkit).

## Como funciona

<p align="center"><img alt="Do pedido ao predicado de pronto: o roteador imprime um cabeçalho e escolhe um playbook, os passos viram tarefas, as skills carregam sob demanda e o predicado é observado ao vivo." src="docs/assets/flow.svg" width="100%"></p>

Em qualquer tarefa que não seja trivial, o agente imprime este cabeçalho antes de ler ou editar código:

```text
[GIFISI-HARNESS] Task Type: <categoria> | Playbook: <playbook escolhido>
Reason: <1 frase dizendo por que esse playbook serve>
Done Predicate: <condição exata e verificável no artefato real>
```

Em seguida copia os passos numerados do playbook para a lista de tarefas e os executa em ordem. Só termina depois de observar o predicado no app rodando, na saída do CLI ou no arquivo gerado; se não conseguir observar, informa `INCONCLUSIVE`. Cada decisão e verificação vira uma linha em `.gifisi/decisions.tsv`, e erros repetidos sobem uma escada de correção de cinco níveis: tipos/arquitetura, lint ou teste, hook ou gate, texto e remoção de prosa duplicada. Quando duas rotas servem, `node scripts/classify-task.mjs "<pedido>"` as ordena, com sinais em inglês e em português. O desenho está em [docs/design.md](docs/design.md) (em inglês).

## Instale pedindo para a sua IA

Cole isto no Claude Code, no Codex, no Gemini CLI, no Cursor ou no Copilot:

```text
Clone https://github.com/GiFiSi/gifisi-harness em ~/gifisi-harness (ou atualize, se já existir) e siga o INSTALL.md dele
```

A IA confere o Node e o Git, clona ou atualiza o repositório, instala, confere, oferece atualização automática diária e termina com um resumo simples. Depois, "atualize o gifisi-harness" ou "remova o gifisi-harness" funcionam do mesmo jeito. Os passos que ela segue estão em [INSTALL.md](INSTALL.md).

## Instalação manual (para desenvolvedores)

Node 18+ e bash (Git Bash no Windows). `./install.sh --global --hooks` para todas as sessões, `./install.sh --project <caminho>` para um projeto. Opções, idempotência e desinstalação estão em [docs/setup.md](docs/setup.md).

## O que tem dentro

| | | Onde |
|---|---|---|
| Playbooks | 22 | [core/playbooks/](core/playbooks/) |
| Princípios | 24 | [core/principles/](core/principles/) |
| Skills | 31 | [core/skills/](core/skills/) |
| Prompts | 9 | [core/prompts/](core/prompts/README.md) |
| Templates | 31 | [core/templates/](core/templates/) |

A lista completa, com uma linha por item, está em [docs/catalog.md](docs/catalog.md).

## Como verificar

Rode a partir de um checkout deste repositório:

```bash
node scripts/validate-harness.mjs          # conjuntos canônicos, formatos, links, deriva do roteador, testes
node scripts/check-install.mjs             # instala duas vezes por cenário: 1ª limpa, writes=0 na 2ª
node scripts/run-autonomous-smoke-test.mjs # app quebrado: reproduz, corrige, adiciona feature, refatora, verifica ao vivo
node scripts/router-ablation.mjs           # roteador sempre ativo vs stub sob demanda: custo de contexto e acerto de rota
```

[docs/quality.md](docs/quality.md) explica o que cada um verifica e o que não verifica.

## Limites

- O teste de fumaça não é um agente. As edições de código são substitutos roteirizados; a classificação, os testes, as checagens HTTP ao vivo, o portão de qualidade e as linhas de decisão ao redor delas são execuções reais.
- A instalação global grava `.cursor/rules/gifisi-harness.mdc`. O Cursor pode só carregar regras de usuário que você adicionar nas Configurações, e o instalador não verifica se ele carrega.
- O roteador é texto. `./install.sh --global --hooks` registra o mesmo hook de gate no Claude Code, no Codex, no Gemini CLI e no Cursor, cada um no formato que o cliente lê; a instalação de projeto registra para o Copilot em `.github/hooks/`, onde a saída de `userPromptSubmitted` é descartada hoje, então esse registro não é uma injeção comprovada. O cabeçalho mostra quando o roteamento não aconteceu.
- Context7, Graphify e RTK são opcionais e verificados antes do uso.
- Instalar ferramentas, publicar, dar push e ações destrutivas continuam exigindo o seu OK explícito.

## Documentação

A documentação detalhada está em inglês: [Arquitetura](docs/architecture.md) · [Design](docs/design.md) · [Setup](docs/setup.md) · [Qualidade](docs/quality.md) · [Onboarding](docs/onboarding.md) · [Catálogo](docs/catalog.md) · [Produto](docs/PRODUCT.md) · [Contribuindo](docs/CONTRIBUTING.md) · [Segurança](SECURITY.md)

## Créditos e licença

MIT ([LICENSE](LICENSE)). Adapta o pstack, de Lauren Tan, e o Vibe Coding Toolkit, de Matheus Gomes, ambos MIT. Os textos das licenças e a lista do material adaptado estão em [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).

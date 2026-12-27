# testcaseAI report

Envia os resultados dos testes e a cobertura do GitHub Actions para o Dashboard do [testcaseAI](https://testcaseai.com.br). [English below](#english).

## Como usar

No job que roda os testes:

```yaml
permissions:
  contents: read
  id-token: write   # identifica o job; não é preciso criar senha

steps:
  # ... seus testes, gerando os relatórios ...
  - uses: Khronos-Technology/testcaseai-report@v1
    if: ${{ !cancelled() }}   # envia também quando um teste falha
    with:
      tests: report.xml
      coverage: coverage.xml
```

Antes, um administrador escolhe o repositório em **Tarefas › Configurações › GitHub**, no testcaseAI.

| Entrada | O que é |
|---|---|
| `tests` | Arquivos JUnit XML. Um caminho ou padrão por linha, a partir da raiz do repositório. |
| `coverage` | Arquivos Cobertura XML ou JaCoCo XML. Opcional. |
| `fail-on-error` | `true` reprova o job se o envio falhar. O padrão é `false`: só mostra um aviso. |

Os padrões aceitam `**`. Use aspas quando começarem com `*`: `tests: '**/build/test-results/test/TEST-*.xml'`. As pastas `node_modules` e `.git` ficam de fora.

- **Dados:** o testcaseAI guarda as quantidades, a cobertura e, dos testes que falharam, o nome e uma mensagem curta. O arquivo não é guardado.
- **Mesmo código em dois jobs:** envie a cobertura em apenas um deles, senão as linhas contam duas vezes.
- **Empresas que só permitem actions aprovadas:** quem administra o GitHub precisa liberar `Khronos-Technology/testcaseai-report@*` em **Settings › Actions › General**.
- **Limites:** 20 MB e 1.000 arquivos por envio. PR vindo de fork não envia, porque o GitHub não identifica esses jobs.

## English

Sends test results and coverage from GitHub Actions to the testcaseAI dashboard.

In the job that runs your tests, add the `id-token: write` permission and the step shown above. No password is needed. First, an administrator selects the repository in **Tasks › Settings › GitHub** in testcaseAI.

| Input | Description |
|---|---|
| `tests` | JUnit XML files. One path or glob per line, relative to the repository root. |
| `coverage` | Cobertura XML or JaCoCo XML files. Optional. |
| `fail-on-error` | `true` fails the job when sending fails. Default `false`: only a warning. |

Globs accept `**`. Quote them when they start with `*`: `tests: '**/build/test-results/test/TEST-*.xml'`. The `node_modules` and `.git` folders are skipped.

- **Data:** testcaseAI stores the counts, the coverage and, for failed tests, the name and a short message. The file is not stored.
- **Same code in two jobs:** send coverage from only one of them, otherwise the lines count twice.
- **Companies that only allow approved actions:** a GitHub administrator must allow `Khronos-Technology/testcaseai-report@*` in **Settings › Actions › General**.
- **Limits:** 20 MB and 1,000 files per report. Pull requests from forks cannot send, because GitHub does not identify those jobs.

## Licença / License

[MIT](LICENSE)

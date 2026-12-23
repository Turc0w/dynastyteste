# Dynasty (protótipo 0.9.0 · modular + multiplayer online)

## O que este projeto faz
- Jogo web 3D (Three.js) com mundo procedural
- Modo **Único jogador**
- Modo **Multiplayer online** (salas + sincronização de jogadores via `server.py`)

## Rodar localmente
Na pasta do projeto:

```bash
python server.py
```

Abra: `http://localhost:8000/`

> O Three.js é carregado via CDN (importmap no `index.html`), então precisa de internet.

## Deploy para teste online (recomendado)
Este repositório já inclui:
- `server.py` (serve o jogo + API das salas)
- `Procfile` (`web: python server.py`)
- `requirements.txt` (sem dependências externas)

### Em uma plataforma Python (Render/Railway/Fly.io/VPS)
1. Faça deploy do repositório.
2. Configure o start command:
   - `python server.py`
3. Garanta que a porta venha da variável de ambiente `PORT` (já suportado pelo `server.py`).
4. Abra a URL pública gerada pela plataforma.
5. No jogo, clique em **Multiplayer online** e use essa URL no campo **Servidor online (URL)**.
6. Crie uma sala e compartilhe o código.

### Observações importantes
- **GitHub Pages não executa `server.py`** (não hospeda o backend do multiplayer). Use Pages só se separar front/back (este projeto está pronto para hospedar tudo junto).
- Se o site estiver em `https://`, o servidor multiplayer também deve estar em `https://` (evita bloqueio de mixed content).

## Multiplayer (o que sincroniza nesta versão)
- Posição/rotação dos jogadores
- Nome e cor
- Sala compartilhada + seed do mundo

## Estrutura
- `index.html` / `css/` / `js/` → cliente do jogo
- `server.py` → servidor HTTP + API de salas + SSE (sync em tempo real)
- `assets/` → placeholders (imagens/música)

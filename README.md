
# 🎮 Jogo da Memória

Jogo da memória desenvolvido com **HTML, CSS e JavaScript**, com interface **Pixel Retro** inspirada nos videogames clássicos. O objetivo é encontrar todos os pares de fotografias com o menor número possível de tentativas.

🌐 **[Jogar online pelo GitHub Pages](https://wxsleyb.github.io/jogo_da_memoria/)**

## 🕹️ Dificuldades

O jogo oferece quatro níveis fixos:

| Dificuldade | Pares | Cartas |
| --- | ---: | ---: |
| **Fácil** | 3 | 6 |
| **Médio** | 6 | 12 |
| **Difícil** | 12 | 24 |
| **Muito Difícil** | 16 | 32 |

A quantidade de pares não pode ser personalizada.

## ✨ Funcionalidades

- Cartas com fotografias carregadas pelo **Picsum Photos**, renovadas a cada partida.
- Contador de **tentativas**, **cronômetro** e barra de **progresso**.
- Opções para **pausar/retomar**, **ativar/desativar sons** e **ajustar o tamanho das cartas**.
- **Recorde pessoal** armazenado no navegador, separado por dificuldade.
- Classificação de **1 a 3 estrelas** ao concluir a partida.
- Interface responsiva para computadores, tablets e celulares.
- Integração com **Supabase** para um **ranking global Top 20 por dificuldade**, quando o serviço estiver configurado e publicado.

## 🏆 Pontuação e ranking

Cada tentativa equivale à revelação de **duas cartas**. Ao finalizar, o jogo atribui:

| Classificação | Critério |
| --- | --- |
| ⭐⭐⭐ **3 estrelas** | Até **2 tentativas por par** |
| ⭐⭐ **2 estrelas** | Mais de **2** e até **3 tentativas por par** |
| ⭐ **1 estrela** | Mais de **3 tentativas por par** |

O ranking global, quando habilitado, apresenta os **20 melhores resultados de cada dificuldade**, organizados primeiro por **menos tentativas** e, em caso de empate, por **menor tempo**. Os jogadores podem publicar o resultado com um **apelido**, sujeito a filtros e validações no servidor.

> **Observação:** o ranking depende de um projeto Supabase, da execução do SQL, da publicação da Edge Function e da configuração de `ranking-config.js`. Se a integração estiver indisponível, o jogo ainda pode ser jogado localmente, sem publicar resultados globais.

## ▶️ Como jogar

1. Acesse o [jogo online](https://wxsleyb.github.io/jogo_da_memoria/).
2. Escolha uma das quatro dificuldades.
3. Clique em **Iniciar partida**.
4. Vire duas cartas por vez para encontrar fotografias iguais.
5. Quando as cartas forem iguais, o par permanece revelado; caso contrário, elas voltam a ficar viradas para baixo.
6. Encontre todos os pares para concluir a partida e receber suas estrelas.
7. Com o ranking online habilitado, você também poderá informar um apelido e enviar seu resultado para o Top 20.

## 💻 Como executar localmente

1. Abra o repositório no GitHub e escolha **Code → Download ZIP** ou clone o repositório.
2. Extraia os arquivos e abra a pasta do projeto.
3. Inicie um servidor HTTP local. Por exemplo, com Python instalado, execute na pasta do projeto:

   ```bash
   python -m http.server 8000
   ```

4. Acesse **http://localhost:8000** no navegador.

As fotografias exigem conexão com a internet. Para testar a integração do ranking a partir de um endereço local, também é necessário autorizar essa origem na configuração do Supabase.

## 🧩 Tecnologias

- **HTML5** — estrutura e acessibilidade.
- **CSS3** — estilo Pixel Retro, animações e responsividade.
- **JavaScript** — regras do jogo, contadores, cronômetro e interações.
- **Picsum Photos** — fornecimento das fotografias.
- **GitHub Pages** — hospedagem estática.
- **Supabase (PostgreSQL e Edge Functions)** — backend opcional do ranking global.

## ⚙️ Configuração do ranking online

O repositório inclui os arquivos necessários para configurar a integração:

- `ranking-config.js` — URL pública do projeto Supabase e configuração do Turnstile, se utilizado.
- `ranking-online.js` — comunicação entre o navegador e o backend.
- `supabase/sql/instalar_ranking.sql` — estrutura e procedimentos do banco de dados.
- `supabase/functions/memory-ranking/index.ts` — Edge Function para controlar partidas, validar resultados e filtrar apelidos.
- `CONFIGURAR_SUPABASE.md` — instruções detalhadas de implantação.

**Divirta-se e tente superar seu recorde!** 🏆

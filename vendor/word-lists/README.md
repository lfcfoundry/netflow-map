# Word lists for the Alike tab

Copyright (c) 2026 LFC Foundry. MIT License for our own files; the data below keeps its own licenses, in this folder.

- `vec.bin`: 48 numbers (one byte each) for each word piece, cut down from the 256 numbers of potion-base-8M by MinishLab (MIT, https://github.com/MinishLab/model2vec, npm `counterparts-model-potion` 0.1.0). The table was made with AI; the app only looks words up in it.
- `tables.json`: the word pieces, the noun tree ("wheat" and "barley" are both cereals) and adjective opposites from WordNet (Princeton University, `LICENSE-wordnet.txt`, npm `wordnet-db`).
- Made by `tools/word-lists/bake.py`. `tools/build.mjs` packs both into the page; they are unpacked the first time the Alike tab is opened.

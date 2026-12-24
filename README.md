# Synthetic for Pi & OMP

One [Synthetic](https://synthetic.new) provider; two native extensions.

**Designed for independent use with either [Pi](https://github.com/earendil-works/pi) or [Oh My Pi](https://github.com/can1357/oh-my-pi)** *(no, you don't need both)*.

Dynamic model discovery, loads in automatically:
- the full Synthetic catalog (`GET /openai/v1/models`) with exact wire IDs (`hf:`, `syn:`, `infinite:`),
- per-token pricing published in the same document — `$`-prefixed USD-per-token strings, converted to USD per million; `"0"` prices are verified free, unknown prices stay unknown,
- verified context and output limits from the same rows,
- optional metadata enrichment from OpenRouter & Models.dev.

A model is only selectable with verified pricing **and** verified limits; a selection that disappears or cannot be priced is refused before any request is sent.

## Install

### **[Pi](https://github.com/earendil-works/pi)**
```sh
pi install npm:pi-omp-synthetic
```

### **[OMP](https://github.com/can1357/oh-my-pi)**
```sh
omp plugin install pi-omp-synthetic
```

## Usage

1. Create an [API key on Synthetic](https://synthetic.new/).
2. In [Pi](https://github.com/earendil-works/pi) or [OMP](https://github.com/can1357/oh-my-pi), run `/login`, select Synthetic & paste your key.
3. Select a Synthetic model from the native picker.

For headless use, set `SYNTHETIC_API_KEY`.

`/synthetic info` — model details. The catalog refreshes automatically in the background on startup and before inference; there is no refresh command.

**Preview:** native host installation and authenticated live inference have not been verified; see [Architecture](SPEC.md).

[Architecture](SPEC.md)

[English](README.md) | **Türkçe**

# highlightkit

[![CI](https://github.com/yilmazmurad/highlightkit/actions/workflows/ci.yml/badge.svg)](https://github.com/yilmazmurad/highlightkit/actions/workflows/ci.yml)

[CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) (`CSS.highlights` + `::highlight()`) için küçük, bağımlılıksız bir TypeScript araç seti. Bir DOM alt ağacındaki metni bulur, eşleşmeleri `Range` nesnelerine çevirir ve adlandırılmış vurgular (highlight) olarak kaydeder. Böylece arama sonuçları, sayfa içi arama arayüzleri ve açıklamalar **DOM'a düğüm eklemeden veya sarmalamadan** stillendirilebilir. Eşleşmeler arasında gezinme (sonraki/önceki aktif eşleşme) ve **React 19 hook'ları** içerir.

## Neden?

Arama terimlerini `<mark>` öğeleriyle sarmalayarak vurgulamak kırılgandır:

- **DOM'u değiştirir**; bu da React, Vue gibi sanal DOM kullanan kütüphanelerle çakışır (kaybolan durum, reconciliation hataları, bozulan olay dinleyicileri).
- **Birden fazla öğeye yayılan** eşleşmeler (`un<b>believ</b>able`) için birden çok sarmalayıcı gerekir.
- Vurguları kaldırmak, sarmalayıcıları açıp metin düğümlerini yeniden birleştirmeyi gerektirir.

CSS Custom Highlight API bunu çözer: `Range`'leri doğrudan `::highlight(ad)` ile stillendirirsiniz ve DOM'a dokunulmaz. highlightkit zahmetli kısımları üstlenir: metni öğeler arasında düzleştirmek, karakter konumlarını DOM konumlarına geri eşlemek, Unicode uyumlu eşleştirme ve içerik değiştiğinde vurguları güncel tutmak.

## Özellikler

- 🪶 Sıfır çalışma zamanı bağımlılığı, ESM, strict TypeScript, tree-shakeable (`sideEffects: false`).
- 🚫 **DOM değişikliği yok**: eşleşmeler `CSS.highlights` içine kaydedilen canlı `Range`'lerdir.
- 🧩 Satır içi öğeler (`<b>`, `<a>`, `<span>`…) arasında eşleşme; blok sınırları (`<p>`, `<li>`, `<br>`…) ayraç sayılır, böylece farklı bloklardaki kelimeler birbirine yapışmaz.
- 🙈 İçerik olmayan ve gizli alt ağaçları atlar (`<script>`, `<style>`, `[hidden]`, `aria-hidden`, `display:none`); özel `filter` desteği.
- 🔤 Düz metin veya `RegExp` sorguları; varsayılan olarak büyük/küçük harf duyarsız (Türkçe `İ` ↔ `i` dahil), Unicode kelime sınırlarıyla `wholeWord`, isteğe bağlı `ignoreDiacritics` (`cafe`, `café` ile eşleşir), `limit`.
- 🎯 İki vurgu adı: tüm eşleşmeler (`hk-matches`) ve aktif eşleşme (`hk-matches-active`), öncelik (priority) desteğiyle.
- 🔁 Başa/sona saran `next()` / `previous()` gezinmesi, `activate(index)`, `activateAt(node, offset)`.
- 👀 İsteğe bağlı `MutationObserver` ile içerik değişince sonuçlar güncellenir.
- 🧯 API yoksa (eski tarayıcılar, SSR) güvenli: eşleşmeler yine hesaplanır, boyama işlem yapmaz.
- ⚛️ `useSyncExternalStore` üzerine kurulu, SSR uyumlu React 19 hook'u `useTextHighlight(ref, query)`. React isteğe bağlı peer dependency'dir.

## Kurulum

Paket npm'de yayınlanmamıştır. GitHub üzerinden kurun:

```bash
npm install github:yilmazmurad/highlightkit
# veya
npm install git+https://github.com/yilmazmurad/highlightkit.git
```

`prepare` betiği kurulum sırasında `dist/` klasörünü oluşturur, ek bir derleme adımı gerekmez. Geliştirme için Node.js >= 20 gerekir; tarayıcıda CSS Custom Highlight API destekleyen motorları hedefler (Chrome/Edge 105+, Safari 17.2+, Firefox 140+).

## Kullanım

### Saf TypeScript

```ts
import { createHighlighter } from "highlightkit";

const article = document.querySelector("article")!;
const finder = createHighlighter(article, { activateFirst: true, scrollIntoView: true });

finder.search("vurgu");
console.log(finder.getSnapshot().count); // eşleşme sayısı

finder.next();     // sonraki eşleşmeyi aktif yap (sona gelince başa sarar)
finder.previous(); // önceki eşleşmeyi aktif yap

finder.subscribe((snapshot) => {
  status.textContent = `${snapshot.activeIndex + 1} / ${snapshot.count}`;
});

finder.clear(); // iş bitince finder.destroy()
```

Vurguları CSS ile stillendirin:

```css
::highlight(hk-matches) {
  background-color: #ffe58a;
  color: #000;
}

::highlight(hk-matches-active) {
  background-color: #ff9632;
}
```

Tek seferlik vurgulama:

```ts
import { highlightText } from "highlightkit";

const remove = highlightText(document.body, /TODO|FIXME/g, { name: "todo" });
// daha sonra
remove();
```

Arama seçenekleri:

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `caseSensitive` | `false` | Ayarlanmadıkça düz metin eşleşmesi büyük/küçük harf duyarsızdır. |
| `wholeWord` | `false` | Yalnızca tam kelimeleri eşleştirir (Unicode uyumlu). |
| `ignoreDiacritics` | `false` | `cafe`, `café` ile de eşleşir. |
| `regex` | `false` | Metin sorguyu düzenli ifade kaynağı olarak yorumlar. |
| `limit` | sınırsız | En fazla eşleşme sayısı. |
| `skipHidden` | `true` | Gizli alt ağaçları atlar. |
| `filter` | – | `(element) => boolean`; `false` dönerse alt ağaç atlanır. |
| `observe` | `true` | DOM değişince aramayı yeniden çalıştırır. |
| `activateFirst` | `false` | Her aramadan sonra ilk eşleşmeyi aktif yapar. |
| `scrollIntoView` | `false` | Aktif eşleşmeyi görünür alana kaydırır. |
| `name` / `activeName` | `hk-matches` / `hk-matches-active` | `::highlight()` içinde kullanılan vurgu adları. |

Geçersiz düzenli ifadeler `InvalidQueryError` fırlatır.

### React 19

```tsx
import { useRef, useState } from "react";
import { useHighlightSupport, useTextHighlight } from "highlightkit/react";

export function ArticleSearch() {
  const ref = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const { count, activeIndex, next, previous, supported } = useTextHighlight(ref, query, {
    name: "search",
  });

  return (
    <>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Bul…" />
      <span>{count ? `${activeIndex + 1} / ${count}` : "0 / 0"}</span>
      <button onClick={previous} disabled={!count}>↑</button>
      <button onClick={next} disabled={!count}>↓</button>
      {!supported && <small>Bu tarayıcı vurguları desteklemiyor.</small>}
      <article ref={ref}>
        <p>Arama terimleri, React'in oluşturduğu DOM'a dokunmadan vurgulanır.</p>
      </article>
    </>
  );
}
```

`useTextHighlight` bir ref nesnesi veya doğrudan öğenin kendisini kabul eder (state'te tutulan callback ref'ler için kullanışlıdır). Vurgulamayı duraklatmak için `enabled: false` verin. `useHighlightSupport()` SSR ve hydration sırasında `false` döner.

### Alt seviye yapı taşları

- `buildTextMap(root, options)`: düzleştirilmiş metin ve geldiği metin düğümü parçaları.
- `rangeFromOffsets(map, start, end)`, `locate(map, index)`, `offsetFromPoint(map, node, offset)`: karakter konumları ile DOM konumları arasında dönüşüm.
- `findMatches(text, query, options)`: yukarıdaki seçeneklerle saf metin eşleştirme.
- `HighlightRegistryClient`: `CSS.highlights` için, yalnızca kendi kaydettiği vurguları silen güvenli sarmalayıcı.
- `isHighlightSupported()`: SSR uyumlu özellik tespiti.

## Tarayıcı desteği

CSS Custom Highlight API 2025'ten beri Baseline'dır. Desteklenmediği yerlerde highlightkit eşleşmeleri yine bulur ve `supported: false` bildirir; böylece sayıları gösterebilir veya başka bir gösterime geçebilirsiniz.

## Geliştirme

```bash
npm install
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest run
npm run coverage    # kapsam eşikli vitest
npm run build       # tip tanımlarıyla dist/ üretir
```

## Lisans

[MIT](LICENSE) © 2026 Murat Yılmaz

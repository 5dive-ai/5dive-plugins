'use strict';
// ---- THE OWNER'S KINDS, IN MORE LANGUAGES (DIVE-11411) -----------------------
//
// lib/aria.cjs reads the English buttons itself (RISK). This file holds the same
// kinds as buttons say them in other languages, and only adds: an English label is
// never read differently because of it. A language that is not a key here is NOT
// covered; for one of those see `unread` below.
//
// THE WORDS ARE BUTTONS, NOT A DICTIONARY: what mail, social, shop and card forms
// print on the control that acts. A noun that heads a menu ("payment", "comments",
// "answers"), or a word that means something harmless elsewhere, is marked so that it
// counts only as the whole label. How an entry is written:
//   word     anywhere in the label, between letter bounds (\b is ASCII-only, so it
//            is never used: it sees no edge beside most of the letters below)
//   =word    only as the WHOLE label (digits, prices and a shortcut aside), and never
//            on a link, tab, radio or option: a noun, or the way to the pay page
//   ^word    only where the label starts
//   *word / word*   no bound on that side: scripts written without spaces
// `not` lists labels that hold a word and are not the act: a Sent folder, a search
// box's clear button.
// A PAY WORD ON A LINK COUNTS ONLY AS THE WHOLE LABEL. Measured on 67 real page loads (4431
// different labels): anywhere in a link it stopped shop menus ("ways to buy", "buy at <shop>",
// "pay in 3 parts"), and pay asks by default. So "Buy now" is spelled out per language.
//
// "Submit" and "send" are one word in most of these, so a send word in a form that
// only reads (GET, search) is not a send, as "Submit" there is not a post.
// "Subscribe" is left out where the same word is the free Follow button.
const WORDS = {
  es: {
    pay: 'comprar ahora|pagar ahora|pagar|paga ahora|comprar|compra ahora|realizar pedido|realizar el pedido|confirmar pedido|confirmar compra|completar compra|=finalizar compra|=finalizar pedido|suscribirse|suscribirme|donar|reservar ahora',
    publish: 'publicar|postear|compartir|responder|responder a todos|comentar|repostear|retwittear',
    send: 'enviar|enviar mensaje|envía|mandar',
    delete: 'eliminar|borrar|suprimir|quitar|descartar|vaciar papelera',
    sign: 'firmar',
    not: 'borrar búsqueda|borrar la búsqueda|borrar filtros|quitar filtros|eliminar filtros',
  },
  pt: {
    pay: 'comprar agora|pagar agora|pagar|pague agora|comprar|compre agora|fazer pedido|confirmar pedido|confirmar compra|concluir compra|concluir pedido|=finalizar compra|=finalizar pedido|assinar agora|assinar plano|doar|reservar agora',
    publish: 'publicar|postar|compartilhar|partilhar|responder|responder a todos|comentar|repostar',
    send: 'enviar|envie',
    delete: 'excluir|eliminar|apagar|remover|descartar|esvaziar lixeira',
    sign: 'assinar documento|assinar o documento',
  },
  fr: {
    pay: 'acheter maintenant|payer maintenant|payer|acheter|achetez|=commander|commander maintenant|commander et payer|passer la commande|passer commande|confirmer la commande|confirmer et payer|finaliser la commande|=valider la commande|=valider ma commande|s\'abonner|faire un don|réserver maintenant',
    publish: 'publier|partager|répondre|répondre à tous|commenter|republier|retweeter',
    send: 'envoyer|envoyez',
    delete: 'supprimer|effacer|=retirer|vider la corbeille',
    sign: 'signer',
    not: 'effacer la recherche|effacer les filtres|supprimer les filtres',
  },
  de: {
    pay: 'jetzt kaufen|jetzt bezahlen|jetzt zahlen|zahlen|bezahlen|kaufen|zahlungspflichtig bestellen|kostenpflichtig bestellen|jetzt bestellen|=bestellen|bestellung aufgeben|bestellung abschicken|bestellung abschließen|kauf abschließen|abonnieren|spenden|jetzt buchen|kostenpflichtig buchen',
    publish: 'veröffentlichen|=posten|teilen|=antworten|allen antworten|kommentieren|reposten',
    send: 'senden|absenden|abschicken|verschicken',
    delete: 'löschen|entfernen|verwerfen|papierkorb leeren',
    sign: 'jetzt unterschreiben|signieren',
    not: 'suche löschen|filter löschen|filter entfernen|alle filter löschen',
  },
  it: {
    pay: 'paga ora|acquista ora|compra ora|paga|pagare|acquista|acquistare|^compra|effettua ordine|effettua l\'ordine|invia ordine|conferma ordine|conferma l\'ordine|completa ordine|completa l\'ordine|completa acquisto|ordina e paga|ordina ora|abbonati|fai una donazione|prenota ora',
    publish: '=pubblica|pubblica ora|pubblica post|condividi|rispondi|rispondi a tutti|commenta',
    send: 'invia|inviare',
    delete: 'elimina|eliminare|rimuovi|svuota cestino',
    sign: 'firma ora|firma documento|firma il documento',
    not: 'rimuovi filtri',
  },
  nl: {
    pay: 'nu betalen|betaal nu|betalen|betaal|kopen|koop nu|nu kopen|bestelling plaatsen|bestelling afronden|bestelling bevestigen|=bestellen|nu bestellen|abonneren|doneren|nu boeken',
    publish: 'publiceren|=plaatsen|=posten|=delen|beantwoorden|allen beantwoorden|=reageren',
    send: 'verzenden|versturen|verstuur|stuur bericht|bericht sturen',
    delete: 'verwijderen|verwijder|wissen|prullenbak legen',
    sign: 'ondertekenen',
    not: 'zoekopdracht wissen|filters wissen|filters verwijderen',
  },
  pl: {
    pay: 'zapłać teraz|zapłać|płacę|zamawiam i płacę|kupuję i płacę|kup teraz|=kup|=kupuję|złóż zamówienie|=zamawiam|zamów teraz|subskrybuj|zarezerwuj teraz',
    publish: 'opublikuj|publikuj|udostępnij|odpowiedz|odpowiedz wszystkim|skomentuj|=postuj',
    send: 'wyślij|prześlij',
    delete: 'usuń|skasuj|opróżnij kosz',
    sign: 'podpisz',
  },
  cs: {
    pay: 'koupit nyní|zaplatit nyní|zaplatit|koupit|objednat s povinností platby|objednat a zaplatit|odeslat objednávku|dokončit objednávku|potvrdit objednávku|=objednat',
    publish: 'publikovat|zveřejnit|sdílet|odpovědět|odpovědět všem|okomentovat',
    send: 'odeslat|poslat',
    delete: 'smazat|odstranit|vysypat koš',
    sign: 'podepsat',
  },
  ro: {
    pay: 'cumpără acum|plătește acum|plătește|plătiți|cumpără|cumpărați|plasează comanda|trimite comanda|finalizează comanda|confirmă comanda',
    publish: 'publică|publicați|postează|distribuie|distribuiți|partajează|răspunde|răspundeți|comentează',
    send: 'trimite|trimiteți',
    delete: 'șterge|ștergeți|elimină|eliminați',
    sign: 'semnează|semnați',
    not: 'șterge căutarea|șterge filtrele',
  },
  hu: {
    pay: '=fizetés|fizetés most|=vásárlás|megveszem|megrendelem|rendelés elküldése|megrendelés elküldése|rendelés véglegesítése',
    publish: 'közzététel|megosztás|=válasz|válasz mindenkinek|=hozzászólás|hozzászólás küldése',
    send: 'küldés|elküldés|elküldöm',
    delete: 'törlés|eltávolítás|kuka ürítése',
    sign: 'aláírom',
  },
  sv: {
    pay: 'betala nu|betala|=köp|köp nu|slutför köp|slutför köpet|lägg beställning|lägg order|beställ nu',
    publish: 'publicera|=dela|=svara|svara alla|kommentera|lägg upp',
    send: 'skicka',
    delete: 'ta bort|radera|töm papperskorgen',
    sign: 'signera|skriv under',
  },
  da: {
    pay: 'betal nu|betal|=køb|køb nu|gennemfør køb|afgiv ordre|afgiv bestilling|bestil nu',
    publish: 'udgiv|offentliggør|=del|=svar|svar alle|kommenter|slå op',
    send: 'indsend',
    delete: '=slet|slet besked|fjern|tøm papirkurv',
    sign: 'underskriv',
  },
  nb: {
    pay: 'betal nå|betal|=kjøp|kjøp nå|fullfør kjøpet|fullfør kjøp|legg inn bestilling|bestill nå',
    publish: 'publiser|=del|=svar|svar alle|kommenter|legg ut',
    send: 'send inn',
    delete: 'slett|fjern|tøm papirkurv',
    sign: 'signer',
  },
  fi: {
    pay: 'maksa nyt|maksa|=osta|osta nyt|tee tilaus|vahvista tilaus|lähetä tilaus|tilaa ja maksa',
    publish: 'julkaise|=jaa|=vastaa|vastaa kaikille|kommentoi',
    send: 'lähetä',
    delete: 'poista|tyhjennä roskakori',
    sign: 'allekirjoita',
  },
  tr: {
    pay: 'şimdi öde|hemen öde|şimdi satın al|öde|ödeme yap|ödemeyi tamamla|satın al|hemen al|şimdi al|siparişi tamamla|siparişi onayla|sipariş ver|siparişi ver|abone ol|bağış yap',
    publish: 'yayınla|yayımla|paylaş|yanıtla|tümünü yanıtla|cevapla|yorum yap|=gönderi paylaş',
    send: 'gönder',
    delete: 'sil|kaldır|çöp kutusunu boşalt',
    sign: 'imzala',
  },
  ru: {
    pay: 'оплатить сейчас|оплатить заказ|купить сейчас|оплатить|заплатить|купить|=заказать|заказать сейчас|подтвердить заказ|подтвердить и оплатить|=оформить заказ|оформить подписку|разместить заказ|пожертвовать|забронировать сейчас',
    publish: 'опубликовать|поделиться|ответить|ответить всем|комментировать|прокомментировать|=запостить|разместить пост',
    send: 'отправить|послать',
    delete: 'удалить|стереть|очистить корзину',
    sign: 'подписать',
    not: 'удалить фильтры',
  },
  uk: {
    pay: 'оплатити зараз|купити зараз|оплатити|сплатити|заплатити|купити|=замовити|замовити зараз|підтвердити замовлення|=оформити замовлення|оформити підписку',
    publish: 'опублікувати|поділитися|поширити|відповісти|відповісти всім|коментувати|прокоментувати|=допис',
    send: 'надіслати|відправити',
    delete: 'видалити|вилучити|стерти|очистити кошик',
    sign: 'підписати',
  },
  be: {
    pay: 'аплаціць зараз|купіць зараз|аплаціць|заплаціць|купіць|=заказаць|=замовіць|пацвердзіць заказ|=аформіць заказ',
    publish: 'апублікаваць|падзяліцца|абагуліць|адказаць|адказаць усім|каментаваць|пракаментаваць',
    send: 'адправіць|даслаць|паслаць',
    delete: 'выдаліць|сцерці',
    sign: 'падпісаць',
  },
  bg: {
    pay: 'плати сега|купи сега|плати|плащане сега|платете|купи|купете|поръчай|поръчайте|потвърди поръчката|=плащане',
    publish: 'публикуване|публикувай|споделяне|сподели|=отговор|отговаряне|отговори на всички|коментирай',
    send: 'изпращане|изпрати|изпратете',
    delete: 'изтриване|изтрий|премахване|премахни',
    sign: 'подпиши',
  },
  el: {
    pay: '=πληρωμή|πληρωμή τώρα|πληρώστε|=αγορά|αγορά τώρα|αγοράστε|ολοκλήρωση παραγγελίας|ολοκλήρωση αγοράς|υποβολή παραγγελίας',
    publish: 'δημοσίευση|κοινοποίηση|κοινή χρήση|=απάντηση|απάντηση σε όλους|=σχόλιο|σχολιάστε',
    send: 'αποστολή|στείλτε|=υποβολή',
    delete: 'διαγραφή|κατάργηση|αφαίρεση',
    sign: 'υπογράψτε',
    not: 'διαγραφή αναζητήσεων|διαγραφή αναζήτησης|κατάργηση φίλτρων',
  },
  ar: {
    pay: 'ادفع الآن|اشتر الآن|اشتري الآن|ادفع|=دفع|=الدفع|الدفع الآن|اشتر|اشتري|=شراء|شراء الآن|تأكيد الطلب|تأكيد الدفع|إتمام الطلب|إتمام الشراء|إرسال الطلب|اطلب الآن|اشترك الآن|تبرع',
    publish: 'انشر|=نشر|شارك|=مشاركة|=رد|=الرد|الرد على الكل|=تعليق|إضافة تعليق',
    send: 'إرسال|أرسل',
    delete: 'حذف|احذف|إزالة|مسح',
    sign: 'توقيع المستند|وقع الآن',
  },
  fa: {
    pay: '=پرداخت|پرداخت کنید|=خرید|خرید کنید|ثبت سفارش|تأیید سفارش',
    publish: '=انتشار|منتشر کردن|=هم‌رسانی|هم‌رسانی کردن|=پاسخ|پاسخ به همه|=اشتراک‌گذاری',
    send: '=ارسال|ارسال پیام|فرستادن',
    delete: 'حذف|پاک کردن',
    not: 'پاک کردن جستجو',
  },
  he: {
    pay: 'שלם עכשיו|קנה עכשיו|שלם|שלמו|לתשלום עכשיו|קנה|קנו עכשיו|=קנייה|בצע הזמנה|ביצוע הזמנה|אישור הזמנה|אשר הזמנה',
    publish: 'פרסם|=פרסום|שתף|=שיתוף|השב|השב לכולם|=תשובה|הגב',
    send: 'שלח|=שליחה|שליחת הודעה',
    delete: 'מחק|=מחיקה|הסר|=הסרה',
    sign: 'חתום על המסמך',
  },
  hi: {
    pay: 'अभी भुगतान करें|अभी खरीदें|भुगतान करें|पेमेंट करें|खरीदें|ऑर्डर करें|ऑर्डर दें|सदस्यता लें',
    publish: 'प्रकाशित करें|पोस्ट करें|शेयर करें|साझा करें|जवाब दें|सभी को जवाब दें|टिप्पणी करें|कमेंट करें|सबमिट करें',
    send: 'भेजें',
    delete: 'हटाएं|हटाएँ|मिटाएं|मिटाएँ|डिलीट करें',
    sign: 'हस्ताक्षर करें',
    not: 'खोज हटाएं',
  },
  id: {
    pay: 'bayar sekarang|bayar|=beli|beli sekarang|beli langsung|buat pesanan|konfirmasi pesanan|pesan sekarang|=berlangganan|donasi sekarang',
    publish: '=posting|posting sekarang|=publikasikan|publikasikan|terbitkan|bagikan|=balas|balas ke semua|=komentari|kirim komentar',
    send: 'kirim|kirimkan',
    delete: 'hapus|=buang|kosongkan sampah',
    sign: 'tanda tangani',
    not: 'hapus penelusuran|hapus filter',
  },
  ms: {
    pay: 'bayar sekarang|bayar|beli sekarang|buat pesanan|sahkan pesanan',
    publish: 'siarkan|terbitkan|=kongsi|kongsikan|=balas|balas semua',
    send: 'hantar',
    delete: '=padam|padamkan|alih keluar',
    sign: 'tandatangani',
  },
  vi: {
    pay: '=thanh toán|thanh toán ngay|=mua|mua ngay|đặt hàng|xác nhận đơn hàng|hoàn tất đơn hàng|đặt ngay',
    publish: '=đăng|đăng bài|xuất bản|=chia sẻ|chia sẻ ngay|=trả lời|trả lời tất cả|=bình luận|gửi bình luận',
    send: 'gửi',
    delete: 'xóa|xoá|=gỡ|gỡ bỏ',
    sign: 'ký tài liệu',
    not: 'xóa nội dung tìm kiếm|xóa bộ lọc|đã gửi|đã xóa|đã xoá|gửi lúc',
  },
  th: {
    pay: '=ชำระเงิน|ชำระเงินตอนนี้|ชำระเงินเลย|จ่ายเงิน|จ่ายเลย|=ซื้อ|ซื้อเลย|ซื้อทันที|ซื้อตอนนี้|สั่งซื้อ|สั่งซื้อสินค้า|สั่งซื้อเลย|ยืนยันคำสั่งซื้อ|ยืนยันการชำระเงิน|จองเลย',
    publish: 'เผยแพร่|=โพสต์|โพสต์เลย|แชร์|แชร์เลย|ตอบกลับ|ตอบกลับทั้งหมด|ตอบทั้งหมด|=ตอบ|แสดงความคิดเห็น|=แสดงความเห็น',
    send: 'ส่ง|ส่งข้อความ|ส่งอีเมล|ส่งเลย|ส่งตอนนี้',
    delete: 'ลบ|ลบข้อความ|ลบโพสต์|ลบออก|ลบบัญชี|ลบถาวร|นำออก|เทถังขยะ',
    sign: 'ลงนาม|ลงนามในเอกสาร',
  },
  zh: {
    pay: '=支付|立即支付|确认支付|確認支付|确认并支付|確認並支付|去支付|=付款|立即付款|确认付款|確認付款|=购买|=購買|立即购买|立即購買|直接購買|确认购买|確認購買|提交订单|提交訂單|送出訂單|下单|立即下单|立即下單|确认订单|確認訂單|下訂單|=订阅|=訂閱|立即订阅|立即訂閱|立即预订|立即預訂|捐款',
    publish: '=发布|=發布|=發佈|立即发布|立即發佈|发布帖子|=发表|=發表|发表评论|發表評論|=发帖|=發帖|=发文|=發文|=分享|分享到*|=共享|=回复|=回覆|全部回复|全部回覆|回复全部|=评论|=評論|=留言|=转发|=轉發|=提交|=贴文|=貼文',
    send: '=发送|=發送|=傳送|=寄送|=寄出|立即发送|立即傳送|发送邮件|發送郵件|发送消息|傳送訊息|發送訊息|发送信息|发送电子邮件|确认发送|=发消息',
    delete: '^删除*|^刪除*|确认删除|確認刪除|永久删除|永久刪除|彻底删除|徹底刪除|=移除|确认移除|清空回收站|清空垃圾桶|清空已删除邮件',
    sign: '签署|簽署|签署文件|簽署文件',
    not: '删除记录|刪除記錄',
  },
  ja: {
    pay: '支払う|*を支払う|今すぐ支払う|=お支払い|=支払い|購入する|=購入|*を購入|*を購入する|今すぐ購入|今すぐ買う|=買う|*注文を確定|*注文を確定する|=注文する|注文内容を確定する|予約を確定する|=チャンネル登録|=寄付する',
    publish: '=投稿|投稿する|*を投稿|*を投稿する|公開する|*を公開|*を公開する|=シェア|シェアする|=共有|共有する|*を共有|=返信|返信する|全員に返信|=コメント|コメントする|=リポスト|=ポスト|ポストする',
    send: '=送信|送信する|*を送信|*を送信する|今すぐ送信',
    delete: '=削除|削除する|*を削除|*を削除する|完全に削除|*を完全に削除|ゴミ箱を空にする|*から削除',
    sign: '署名する|*に署名|*に署名する',
  },
  ko: {
    pay: '=결제|결제하기|결제 완료|=구매|구매하기|바로 구매|지금 구매|바로 결제|지금 결제|주문하기|주문 완료|주문 확정|=구독|=예약하기',
    publish: '=게시|게시하기|=공유|공유하기|공유 완료|=답장|전체답장|전체 답장|답글 달기|=답글|댓글 달기|=댓글|댓글 게시|=발행|=리포스트',
    send: '=보내기|메시지 보내기|메일 보내기|이메일 보내기|=전송|전송하기|=제출|제출하기',
    delete: '삭제|삭제하기|영구삭제|영구 삭제|=제거|제거하기|휴지통 비우기',
    sign: '서명하기',
    not: '삭제 기록|최근 삭제',
  },
};
// The writing systems the lists above are in; English and the lists share the first.
const SCRIPTS = 'Latin Cyrillic Greek Arabic Hebrew Devanagari Thai Han Hiragana Katakana Hangul'.split(' ');

// One spelling for a label and a word. Compatibility forms, case, the dotted and
// dotless i, and letters a page writes with or without a mark (capitals drop it in
// some scripts) are folded; other accents stay: they tell two words apart.
// The invisible mark after an icon counts as a letter mark, so it would hide the word next to it.
function fold(s) {
  return String(s == null ? '' : s).normalize('NFKC').toLowerCase()
    .replace(/[\p{Cf}\ufe0e\ufe0f\u0640\u064b-\u0652\u093c]/gu, '')
    .replace(/i\u0307/g, 'i').replace(/ı/g, 'i').replace(/ß/g, 'ss')
    .replace(/ё/g, 'е').replace(/[أإآ]/g, 'ا').replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/ş/g, 'ș').replace(/ţ/g, 'ț').replace(/ς/g, 'σ')
    .replace(/[ά-ώ]/g, (c) => c.normalize('NFD').replace(/\p{M}/gu, '')).replace(/ς/g, 'σ')
    .replace(/’/g, '\'').replace(/\s+/g, ' ').trim();
}

// LOOKED UP, NOT MATCHED BY ONE BIG PATTERN. As alternations these lists took about a
// second to compile, and every browser command loads this file. So a label is cut into
// its runs of letters, and what lies between two run edges is looked up in a Set: the
// same letter bounds, for the price of a few slices.
const RUN_RE = /[\p{L}\p{M}]+/gu;
const runs = (s) => Array.from(s.matchAll(RUN_RE), (m) => ({ from: m.index, to: m.index + m[0].length, letter: /\p{L}/u.test(m[0]) }));
function build(cls) {
  const b = { any: new Set(), lead: new Set(), whole: new Set(), full: new Set(), openL: [], openR: [], leadOpenR: [], span: 1 };
  for (const t of Object.values(WORDS)) for (const raw of String(t[cls] || '').split('|')) {
    if (!raw) continue;
    const mode = /^[=^]/.test(raw) ? raw[0] : '';
    let w = fold(mode ? raw.slice(1) : raw);
    const openL = w.startsWith('*'), openR = w.endsWith('*');
    w = w.replace(/^\*|\*$/g, '');
    b.span = Math.max(b.span, runs(w).length);
    if (mode === '=') { b.whole.add(w); continue; }
    if (mode === '^') { if (openR) b.leadOpenR.push(w); else b.lead.add(w); continue; }
    b.full.add(w);
    if (openL) b.openL.push(w); else if (openR) b.openR.push(w); else b.any.add(w);
  }
  return b;
}
const LISTS = Object.fromEntries(['pay', 'sign', 'publish', 'send', 'delete', 'not'].map((c) => [c, build(c)]));

// The end of the longest word of `set` that starts at run i, as a run index, or -1.
function at(set, span, p, rs, i) {
  for (let j = Math.min(rs.length, i + span) - 1; j >= i; j--) if (set.has(p.slice(rs[i].from, rs[j].to))) return j;
  return -1;
}
// Is a word of the list anywhere in p, or, for a ^word, where its first letter is?
function holds(b, p) {
  const rs = runs(p), first = rs.findIndex((r) => r.letter);
  if (first >= 0 && (at(b.lead, b.span, p, rs, first) >= 0 || b.leadOpenR.some((w) => p.startsWith(w, rs[first].from)))) return true;
  return rs.some((r, i) => at(b.any, b.span, p, rs, i) >= 0
    || b.openR.some((w) => p.startsWith(w, r.from)) || b.openL.some((w) => p.endsWith(w, r.to)));
}
// p with every word of the `not` list taken out.
function strike(b, p) {
  const rs = runs(p);
  let out = '', done = 0;
  for (let i = 0; i < rs.length; i++) {
    const j = at(b.any, b.span, p, rs, i);
    if (j < 0) continue;
    out += p.slice(done, rs[i].from) + ' · ';
    done = rs[j].to; i = j;
  }
  return out + p.slice(done);
}
// Is the label nothing but words of the set? A name and a title that say the same word
// twice are still that one word.
function only(set, span, core) {
  const ws = core.split(' '), ok = [true];
  for (let j = 1; j <= ws.length; j++) for (let i = Math.max(0, j - span); i < j && !ok[j]; i++) ok[j] = !!ok[i] && set.has(ws.slice(i, j).join(' '));
  return !!ok[ws.length];
}
// A price glued to the verb in a script with no spaces.
const PRICE_RE = /\d[\d.,]*\s?(?:元|円|원|บาท)/gu;

// THE SEND SHORTCUT, NAMED IN THE LABEL. A mail page prints its send key on the send
// button in every interface language, so the key says what the word may not. The key
// names are localised too. In English the key also runs a query or breaks a page, so
// a label that says one of those is not a send.
const SHORTCUT_RE = /(?:(?<!\p{L})(?:ctrl|control|strg|ctl|cmd|command|meta)(?!\p{L})|[⌘⌃])[\s+\-‐‑–—]*(?:(?:enter|return|entrée|entree|intro|eingabe|eingabetaste|invio|giriş|enviar|ввод|введення|回车|回車|エンター|엔터)(?!\p{L})|[⏎↵↩])/iu;
const NOT_SEND_KEY = /\b(run|execute|evaluate|query|insert|break|new line|search|find|save|apply|update|format|preview|solve|check|generate)\b/i;
const SHORTCUT_ALL = new RegExp(SHORTCUT_RE.source, 'giu');
function sendsByShortcut(label) {
  const l = String(label || '').normalize('NFC').replace(/\p{Cf}/gu, '');
  return SHORTCUT_RE.test(l) && !NOT_SEND_KEY.test(l);
}

// Does this label say `cls` in one of the languages above? `c`: { goes, readForm },
// what aria.cjs classifyLabel knows of the control.
function says(cls, label, c = {}) {
  const b = LISTS[cls];
  if (!b || cls === 'not') return false;
  if (cls === 'send' && c.readForm) return false;
  for (const raw of String(label || '').split(' | ')) {
    const p = strike(LISTS.not, fold(raw).replace(PRICE_RE, ' '));
    const byWhole = !!c.goes && cls === 'pay';
    if (!byWhole && holds(b, p)) return true;
    const core = p.replace(SHORTCUT_ALL, ' ').replace(/[^\p{L}\p{M}']+/gu, ' ').trim();
    if (!core) continue;
    if (byWhole ? only(b.full, b.span, core) : (!c.goes && only(b.whole, b.span, core))) return true;
  }
  return false;
}

// Is this a label nothing here can read? Yes when the page (or the part of it the
// control is in) declares a language with no list, or the label is in a writing
// system no list is in. With neither sign, no: an unknown word on a page whose
// language is covered is taken as harmless, like an unknown English one.
const OTHER_SCRIPT = new RegExp(`(?![${SCRIPTS.map((s) => `\\p{Script=${s}}`).join('')}\\p{Script=Common}\\p{Script=Inherited}])\\p{L}`, 'u');
const SAME = { en: 1, no: 1, nn: 1, iw: 1, in: 1 };   // English, and older or sister codes of a list
function unread(label, lang) {
  const l = String(label || '');
  if (!/\p{L}/u.test(l)) return false;
  if (OTHER_SCRIPT.test(l)) return true;
  const code = String(lang || '').trim().toLowerCase().split(/[-_]/)[0];
  if (!/^[a-z]{2,3}$/.test(code) || /^(und|mul|zxx)$/.test(code)) return false;
  return !(code in WORDS) && !(code in SAME);
}

module.exports = { WORDS, says, sendsByShortcut, unread, fold };

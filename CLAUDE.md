# ツボ記録 — 開発の引き継ぎメモ（Claude 向け）

鍼灸の施術記録アプリ。来院ごとに、使ったツボをリストから選んで記録し、「症状ごとの効いたツボ」を集計する。
使い方と機能の説明は `README.md` にある。ここには、コードを読むだけでは分からない決まりと作業の流れを書く。

- 公開先：https://sivadxxx.github.io/tsubo-kiroku/ （GitHub Pages。`main` ブランチの直下をそのまま公開）
- 使う人：開発者本人だけ。iPad（GoodNotes と Split View で並べる）・iPhone・Mac で使う。
  問診票と手書きメモは GoodNotes に残す前提で、このアプリは置き換えない。

## 作業を始める前に

- 開発は複数の Mac で行う。**始める前に必ず `git pull`、終わったら必ず `git push`** する。
- 必要なもの：`git`、`gh`（GitHub にログイン済み）、`python3` と Pillow（`src/build.py` が使う）。

## 設計の決まり

- 素の JavaScript（ES modules）。ビルド工程やフレームワークは入れない。
  - `index.html` 画面の骨組みと見た目（CSS はここに全部）
  - `app.js` 画面の動きのすべて（`h()` で DOM を作り、`render()` で描き直す。ハッシュで画面を切り替える）
  - `stats.js` 集計の計算だけ（画面に依存しない。`node` で単体で試せる）
  - `store.js` 端末の中への保存（IndexedDB、DB 名 `tsubo-kiroku`）
  - `cloud-firebase.js` ログインとクラウドへの保存、`config.js` Firebase の接続先（秘密の鍵ではない）
  - `monshin.js` 問診の録音と OpenAI への問い合わせ、`pdf.js` まとめの PDF（下の「問診の録音」）
  - `src/build.py` アイコン・`manifest.webmanifest`・`sw.js` を作る。`src/cloud-mock.js` は動作確認用のにせのクラウド、`src/ai-mock.js` はにせの AI（どちらもキャッシュに入れない）
- 見た目：クリーム色の地にテラコッタのアクセント（`:root` の変数）。ほかのアプリ（ツボマップ3D・人体図）とそろえる。
- 画面の文言とコードのコメント、コミットメッセージは、平易な日本語で書く。
- **スマホ幅を先に考える**（iPad の Split View と iPhone で使うため）。押すところは 44px 以上。
- **公開リポジトリなので、使う人の勤務先の名前や個人情報を、コード・コメント・コミットに書かない。**
  場所の名前は、アプリの中で使う人が入力する（コードには「治療院」という仮の名前だけがある）。
- 患者は「場所」に属する。場所ごとに「番号で管理」（カルテの番号と呼び名。氏名は入れない）か「名前で管理」かを選ぶ。
  ツボと症状のリストは、すべての場所で共通。
- 担当者（`staff`）は、来院の記録ごとに1人（`visit.staffId`。なくてもよい）。担当者は、出ている場所をいくつでも持ち（`staff.placeIds`）、
  来院の記録ではその場所の担当者だけを出す。`placeIds` が空の担当者は、すべての場所で選べる。名前は全体で重ならないようにする。
  `staff.placeId` は場所を1つしか持てなかった版（1.5）の書き方で、読むときだけ受け付ける（保存しなおすと `placeIds` になる）。
  記録の種類を足すときは、`store.js` の `KINDS` と `VER`、`app.js` の `db` と `DATA_KINDS` をそろえる
  （Firebase のルールは `kiroku/{uid}/{kind}/{id}` で、種類を足しても変更はいらない）。
- ツボ・症状・担当者は、「リスト」でつまみを引いて並べ替えられる。並べた順は、それぞれの `order`（0 からの番号）に入る。
  `order` のないもの（並べ替える前・あとから足したもの）は後ろに回し、これまでの順（ツボはグループ → 名前、ほかは登録した順）で並べる。
  並べ替えは `app.js` の `sortable()`。引いている行は DOM の中で動かさない（動かすと指を離したことになる）。つまみには `touch-action:none` が要る。
- ツボと症状は、ほかのツボ・症状に「まとめる」ことができる（`mergeItem()`、付け替えは `mergedVisit()`）。来院の記録を付け替えてから、元のものを消す。
  症状は、来院の `symptoms` とツボの行の `symptomId`。ツボは、行の `tsuboId`。ツボで、同じ来院に同じ側の行が重なったら1行にするが、
  効果やねらいが食い違うときは2行のまま残す（記録をなくさない）。担当者には、まとめる機能はない。
- 統計の「ツボランキング」は、ツボの行（`rows`）1つを1回と数える（同じ来院で左と右を別の行にすると2回）。
  期間は、こよみの区切り（その日・月曜からの1週間・その月・その年。`rankRange()`）。今日までの7日間などではない。
- 患者の画面（`#/p/{id}`、`viewPatient`）は、その患者のまとめ。主ボタンの下に「患者さんの情報」（`patientInfoCard`）・「問診のまとめ」（`patientTalkCard`。新しいものは全文、前のものは `<details>`）・
  「使ったツボ」（`patientTsuboCard`。この患者の来院だけを集計し、行は統計と同じ `statRow()`）を並べ、いちばん下が「これまでの記録」。
  ツボの並べ方・症状のしぼり込み・すべて見るは `pv`（ほかの患者を開くと初めに戻す）、まとめの開け閉めは `pvTalkOpen` に持つ。
- 効果は 3=◎ 2=○ 1=△ 0=×、未入力は `null`。「効いた」は ◎ と ○。割合は、効果を入れた回数に対するもの。

## 問診の録音（AI）

- `monshin.js`：録音（`getUserMedia` + `MediaRecorder`）と、OpenAI への問い合わせ（`transcribe`・`summarize`・`checkKey`）だけ。画面に依存しない。
  AI は OpenAI だけ。ブラウザから `fetch` で直接呼ぶ（SDK なし）。整理を別の会社の AI に替えるときは `summarize` だけを差し替える。
  `pdf.js`：まとめを A4 の PDF にする（canvas に描いて JPEG にし、自前で PDF を組み立てる）。
- 文字起こしは `gpt-4o-transcribe-diarize`（`/v1/audio/transcriptions`、`response_format=diarized_json`、`chunking_strategy=auto`、`language=ja`）。
  このモデルは `prompt`（用語のヒント）を受け付けないので、症状とツボの名前は、まとめのときに渡す。**OpenAI はこのモデルを 2027-02-26 に止める予定**。
  止まったとき（モデルが使えないと返ってきたとき）は、`transcribe` が `gpt-transcribe`（`languages[]=ja`、症状とツボの名前を `keywords[]`、話者分けなし）で同じ録音をやり直し、
  そのページを開いているあいだは最初から `gpt-transcribe` を使う（`console.info` に1行出すだけで、画面には出さない）。`?mock` でキーを `old…` にすると再現できる。
  整理は `/v1/responses`（`instructions` + `input`、`store: false`）。答えの文は `output` の中の `message` → `output_text` にある（`output_text` という項目は SDK だけのもの）。
- 来院の記録に `visit.talk = { summary, transcript, at }` を持つ（種類は増やしていないので `KINDS`/`VER` は変えていない）。`talk` があれば空の来院ではない。
- 録音は、文字にし終えるまで、別の IndexedDB `tsubo-kiroku-rokuon`（ストア `clips`）に置く（ログイン中に差し替わる `store` は使わない）。
  1本ずつ（数分ごとにレコーダーを作り直す）すぐ保存し、まとめを保存できたら、その来院の録音を消す。失敗したら残す。文字にできた分は `clip.text` に覚え、やり直しで二重に払わない。
  録音中・未処理の録音がある来院も、空として自動では消さない。来院・患者を消すときは、その録音も消す。
- 録音の状態は `monshin.js` のモジュール変数（`rec`）。経過時間は `[data-rec-time]` の文字だけを書き換える（`render()` しない）。録音中にほかの画面へ移ると `#recbar` が出る。
- iPad では、アプリを画面から隠すとマイクが止められ（track が muted）、ページごと止まることもある。隠しているあいだは録れないので、その時間（「録れていないあいだ」）を記録に残す。
  `monshin.js` の `check()` が、マイクの mute / unmute と、1秒ごとの見回り（前の見回りから15秒以上あき、画面が隠れていたか戻ったところ）で見つけ、重なりは1つにまとめる。3秒未満は数えない。見回りのほうは、指でさわる端末と `?mock` だけで使う（パソコンのブラウザは隠れたタブの見回りを遅らせるだけで、録音は続くため）。
  今回の録音の分は `rec.gaps`（`{ at, sec }`）、いま止まっているかは `rec.gapOpen`、画面に戻って5秒たっても止まったままなら `rec.stuck`（画面で録音のやり直しをすすめる。自動ではやり直さない）。
  録音の1本（clip）には、その1本のあいだに終わった分を `gaps` に入れる（区切りをまたいでも切らず、終わった1本にまるごと入れる。止めたときに開いていた分は最後の1本へ）。
  まとめるとき、各1本の文の前に「（◯時◯分ごろ、約◯秒 録音が止まっていました）」の行を入れ、まとめのいちばん上に「※ 録音が止まっていた時間があります（合計 …）」を、AI ではなくコードで置く。
  合計は全文の中の印から数えるので（`gapSecOf`）、「まとめなおす」や「続きの録音」でも消えたり重なったりしない（`visit.talk` の形は変えていない）。
  動作確認用に、`?mock` のにせのマイクで録音しているときだけ `window.__recGap(秒)` がある（その秒数マイクが止まっていたことにする。`__recGap(秒, true)` で止まったままにし、`__recGap(0)` で戻す）。
- **API キーは `meta`（`aiKey`）だけ**。クラウド・控え・CSV・ログ・エラーの文に出さない（OpenAI の 401 の文にはキーの一部が入るので、画面には出さない）。
  整理の AI は `aiModel`、まとめ方の指示は `aiPrompt`（なければ `DEFAULT_PROMPT`）、最初の同意の確認は `aiConsent`。
- 動作確認：`http://localhost:8768/?mock&seg=3`。`?mock` のときだけ、にせの AI（`src/ai-mock.js`。monshin.js の `fetch` を差し替える）を使い、
  マイクが使えなければにせの音で録音する。`seg=3` で区切りを3秒にする。キーが `fail…` で 401、`net…` で通信失敗、`limit…` で 429 を再現する。
  本物の OpenAI には、キーがないので Claude からは試せない。本物での確認は、使う人に頼む。

## 保存と同期のしくみ

- ログインしていないとき：記録は IndexedDB（`store.js`）。ログインしているとき：Firestore の
  `kiroku/{本人のID}/{places|patients|visits|tsubo|symptoms|staff}/{id}`。端末ごとの設定（`meta`）は、いつも端末の中。
- 画面側は `store`（`put` / `del` / `putMany` / `delMany`）しか使わない。ログインすると `store` がクラウド用に差し替わる。
  クラウドへの書き込みは**待たない**（電波がないときは端末にたまり、あとで送られる。待つと画面が止まる）。
- ログインしたとき（`mergeLocalIntoCloud`）：端末の中の記録をクラウドの記録と1つにまとめる。同じ名前の場所・ツボ・症状・担当者は
  クラウド側の ID に寄せる。クラウドに届いたことを読み直して確かめてから、端末の中の記録を消す。
- ほかの端末からの変化は `remoteChanged()` で描き直す。入力の途中や重ねた画面を開いているあいだ（`busy()`）は、あとに回す。
- **IndexedDB の `VER` を上げるとき**：古い版を開いたままのタブがあると、新しい版は作り替えを待たされる。
  `onblocked`（案内を出す）と `onversionchange`（古いタブが手を離して読み込み直す）を必ず残すこと。
- Firebase は、ツボマップ3D と同じプロジェクト `tsubomap3d`。ルールは Firebase の管理画面にあるものが正。
  ツボ記録の分は次のかたまり（`hasRole` はツボマップ3D のルールにある関数。管理者だけが、自分の記録だけを読み書きできる）。
  ルールの変更は、使う人が管理画面で貼り付けて「公開」する（Claude からは変更しない）。

  ```
  match /kiroku/{uid}/{kind}/{id} {
    allow read, write: if hasRole(['owner']) && request.auth.uid == uid;
  }
  ```

## 動作確認

- 手元で開く：このフォルダで `python3 -m http.server 8768 --bind 127.0.0.1`（`.claude/launch.json` の `tsubokiroku`）。
  localhost では Service Worker を登録しない。
- 同期の確認は、にせのクラウドで行う：`http://localhost:8768/?mock`。パスワードは `testpass1`。
  メールアドレスが `norules@` で始まると、ルール未設定のときと同じく断られる。
  「クラウド」の中身は localStorage にあり、別の文書（iframe や別タブ）から書き換えると、ほかの端末からの変化を再現できる。
- **本物の Firebase には、Claude はログインできない**（パスワードを入力しない）。本物での確認は、使う人に頼む。
- iPad の Split View 相当（幅 507px）と iPhone 相当（幅 375px）で、はみ出しがないかを見る。
- 確認で入れたテストデータは、終わったら消す（IndexedDB の `tsubo-kiroku` と `tsubo-kiroku-rokuon`、localStorage、sessionStorage）。

## 公開の流れ

1. `python3 src/build.py`（`sw.js` の版が変わり、使う人の端末が新しい内容に入れ替わる。**直したあとは必ず実行**）
2. コミットして `git push origin main`
3. GitHub Pages の反映を待ち、公開されたファイルが手元と同じかを照らし合わせる
4. 使う人の端末では、アプリを開くと裏で新しい版が入り、まだ何もさわっていなければその場で切り替わる（版 1.14 から。さわったあとなら、閉じて開き直すと切り替わる）。1.13 より前から上げるときは、2回開き直す

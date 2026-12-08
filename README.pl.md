<p align="center"><img src="docs/images/icon.png" width="96" alt="Ikona Tellslip"></p>

<h1 align="center">Tellslip</h1>

<p align="center"><a href="README.md">English</a> · <a href="README.pl.md">Polski</a></p>

<p align="center"><b>Sprzedaje uzbrojoną kwotę tokena, gdy obserwowane portfele zaczynają go zrzucać, i pokazuje paragon na ekranie blokady.</b></p>

<p align="center">
  <a href="https://github.com/ptakkakh/tellslip/releases">Pobierz APK</a> ·
  <a href="docs/beta.md">Przewodnik po becie (EN)</a> ·
  <a href="docs/program.md">Zasady programu (EN)</a> ·
  <a href="SECURITY.md">Bezpieczeństwo (EN)</a>
</p>

Tellslip to aplikacja na Androida z programem na Solanie. Kupujesz token
gdziekolwiek. Tellslip pokazuje, kogo pilnowałby przy tym tokenie: twórcę
i insiderów, dużych wczesnych kupujących, płynność puli. Uzbrajasz strażnika
jedną zgodą w portfelu. Gdy te portfele zaczynają sprzedawać, program sprzedaje
uzbrojoną kwotę, za co najmniej 94% uczciwej ceny, i wypłaca tylko na Twoje
konto.

Beta działa na devnecie Solany ze środkami testowymi, bez prawdziwych
pieniędzy. Kupujesz monetę w prawdziwej puli na devnecie i uzbrajasz na niej
strażnika; jej insiderzy, portfele prowadzone przez keepera, po kilku minutach
sami zaczynają sprzedawać, a strażnik cię wyprowadza. Portfel ustawiony na
devnet jest opcjonalny: podłączony trzyma monetę i podpisuje zakup oraz
strażnika, a bez niego aplikacja podpisuje własnym kluczem devnet.

<p align="center"><img src="docs/images/demo.webp" width="300" alt="Ćwiczenie na devnecie: uzbrojenie, sprzedaż insiderów, sprzedaż strażnika i paragon"></p>

| Kogo byśmy pilnowali | Co pokaże portfel | Okres wstrzymania | Paragon na zablokowanym ekranie |
|---|---|---|---|
| <img src="docs/images/sheet.png" width="180" alt="Kogo byśmy pilnowali: insiderzy, wcześni kupujący, podłoga i o ile jedna sprzedaż insiderów ruszyłaby cenę"> | <img src="docs/images/consent.png" width="180" alt="Może i nie może, przed zgodą w portfelu"> | <img src="docs/images/countdown.png" width="180" alt="Obserwowane portfele zaczęły sprzedawać; sprzedaż za 3 s"> | <img src="docs/images/lock-screen.png" width="180" alt="You are out na ekranie blokady"> |

Nagrane na emulatorze Androida z monetą ćwiczebną na devnecie; oczekiwanie w
animacji jest skrócone.

## Jak to działa

| Krok | Co się dzieje | Gdzie |
|---|---|---|
| Uzbrojenie | Portfel zatwierdza dokładną kwotę dla konta strażnika, nic więcej | Twój portfel, potem program (`arm`) |
| Obserwacja | Keeper czyta obserwowane portfele i pulę co 2 sekundy | `services/keeper` |
| Wyzwolenie | Insiderzy o 25% w dół, dwóch wczesnych kupujących wychodzi albo płynność spada o 20%, utrzymane przez ustaloną liczbę slotów | Program (`trip`), sprawdzane on-chain |
| Sprzedaż | Strażnik sprzedaje uzbrojoną kwotę do puli z podłogą 94% uśrednionej uczciwej ceny | Program (`sell`): wpływy idą tylko na Twoje konto |
| Paragon | Ile dostałeś, ile dałoby trzymanie i ile sekund minęło między ich sprzedażą a Twoją | Aplikacja, na ekranie blokady |
| Odwołaj wszystko | Zamyka wszystkich strażników i usuwa wszystkie zgody jedną transakcją | Zawsze na ekranie |

Trzy obietnice programu i testy, które ich pilnują, opisuje
[docs/program.md](docs/program.md): rusza tylko uzbrojoną kwotę, tylko po
wyzwoleniu i tylko na Twoje konto.

## Z czego jest zbudowany

| Część | Technologia |
|---|---|
| Aplikacja | Expo i React Native, Mobile Wallet Adapter |
| Program | Anchor 1.2, testy w LiteSVM na prawdziwych programach Raydium CPMM i PumpSwap |
| Dane | Dane on-chain CoinGecko i GeckoTerminal przez Cloudflare Worker, który trzyma klucz |
| Keeper | Node 22 na Fly.io |

Każda część ma testy; pokrycie i testy mutacyjne sprawdza CI
([CONTRIBUTING.md](CONTRIBUTING.md#tests)).

## Uruchomienie

[docs/development.md](docs/development.md) opisuje emulatory, lokalny walidator
i każdą usługę. W skrócie:

```
docker compose run --rm anchor programs/tellslip/test.sh
docker compose up -d localnet
npm ci && npm test
```

## Zbudowane od 1 grudnia

Cały kod powstał na ten hackathon, od 6 grudnia 2026. Aplikacja wystartowała
z oficjalnego szablonu `expo-kit-wallet` (`git show scaffold`). Przy pisaniu
pomagali agenci programistyczni; każda zmiana była przejrzana i przetestowana.

## Licencja

[MIT](LICENSE). To nie jest porada inwestycyjna. Dane o tokenach z CoinGecko
i GeckoTerminal, pokazywane z godziną.

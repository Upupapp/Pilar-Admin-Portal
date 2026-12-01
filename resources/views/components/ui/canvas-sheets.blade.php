@props(['variant' => 'app'])

{{-- Background curves (redesign 2026-12): soft layered sheets in the seal's
     sky and sea blues, each edged with a thin white line. Decorative only:
     hidden from assistive tech and never in the way of a click. The parent
     needs `relative isolate` (or another stacking context) so z-index -1
     keeps them behind the content.
       app    - in-app pages: crescents off the top-right, sweeps from the bottom-left
       panel  - the sign-in form panel: slimmer sheets at its edges
       splash - the loading screen: full-bleed sheets with a glow in the middle --}}
<div aria-hidden="true" {{ $attributes->merge(['class' => 'absolute inset-0 -z-10 overflow-hidden pointer-events-none']) }}>
@if ($variant === 'panel')
    <svg viewBox="0 0 560 900" preserveAspectRatio="xMaxYMax slice" class="absolute inset-0 w-full h-full">
      <defs>
      <linearGradient id="lgsr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3eefb"></stop><stop offset="1" stop-color="#8fb8e6"></stop></linearGradient>
      <linearGradient id="lgsl" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf2fc"></stop><stop offset="1" stop-color="#9cc0ea"></stop></linearGradient>
          </defs>
      <path d="M434 -20 C371 198 384 360 400 522 S459 828 489 920 L580 920 L580 -20 Z" fill="url(#lgsr)" fill-opacity="0.30" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M457 -20 C394 198 410 360 426 522 S473 828 503 920 L580 920 L580 -20 Z" fill="url(#lgsr)" fill-opacity="0.43" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M480 -20 C417 198 436 360 452 522 S488 828 517 920 L580 920 L580 -20 Z" fill="url(#lgsr)" fill-opacity="0.56" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M503 -20 C440 198 462 360 479 522 S502 828 531 920 L580 920 L580 -20 Z" fill="url(#lgsr)" fill-opacity="0.69" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 749 C63 766 145 837 344 920 L-20 920 Z" fill="url(#lgsl)" fill-opacity="0.26" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 775 C63 792 118 845 281 920 L-20 920 Z" fill="url(#lgsl)" fill-opacity="0.39" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 801 C63 818 92 854 218 920 L-20 920 Z" fill="url(#lgsl)" fill-opacity="0.52" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 827 C63 844 65 862 155 920 L-20 920 Z" fill="url(#lgsl)" fill-opacity="0.65" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
    </svg>
@elseif ($variant === 'splash')
    <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" class="absolute inset-0 w-full h-full">
      <defs>
      <linearGradient id="spsr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3eefb"></stop><stop offset="1" stop-color="#8fb8e6"></stop></linearGradient>
      <linearGradient id="spsl" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf2fc"></stop><stop offset="1" stop-color="#9cc0ea"></stop></linearGradient>
            <radialGradient id="spsg"><stop offset="0" stop-color="#d6e7fb" stop-opacity=".95"></stop><stop offset=".55" stop-color="#e4eefb" stop-opacity=".55"></stop><stop offset="1" stop-color="#eef4fc" stop-opacity="0"></stop></radialGradient>
          </defs>
      <circle cx="720" cy="400" r="330" fill="url(#spsg)"></circle>
      <path d="M1140 -20 C990 198 1020 360 1060 522 S1200 828 1270 920 L1460 920 L1460 -20 Z" fill="url(#spsr)" fill-opacity="0.30" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M1195 -20 C1045 198 1082 360 1122 522 S1234 828 1304 920 L1460 920 L1460 -20 Z" fill="url(#spsr)" fill-opacity="0.43" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M1250 -20 C1100 198 1144 360 1184 522 S1268 828 1338 920 L1460 920 L1460 -20 Z" fill="url(#spsr)" fill-opacity="0.56" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M1305 -20 C1155 198 1206 360 1246 522 S1302 828 1372 920 L1460 920 L1460 -20 Z" fill="url(#spsr)" fill-opacity="0.69" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 540 C150 580 344 750 820 920 L-20 920 Z" fill="url(#spsl)" fill-opacity="0.26" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 602 C150 642 281 770 670 920 L-20 920 Z" fill="url(#spsl)" fill-opacity="0.39" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 664 C150 704 218 790 520 920 L-20 920 Z" fill="url(#spsl)" fill-opacity="0.52" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 726 C150 766 155 810 370 920 L-20 920 Z" fill="url(#spsl)" fill-opacity="0.65" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path>
      <path d="M-20 230 C120 170 250 80 330 -20 L-20 -20 Z" fill="url(#spsl)" fill-opacity="0.16" stroke="#ffffff" stroke-opacity=".8" stroke-width="1.4"></path>
      <path d="M-20 160 C100 110 190 40 240 -20 L-20 -20 Z" fill="url(#spsl)" fill-opacity="0.26" stroke="#ffffff" stroke-opacity=".8" stroke-width="1.4"></path>
    </svg>
@else
    <svg aria-hidden="true" viewBox="0 0 760 1000" class="absolute top-0 right-0 w-[760px] h-[1000px] max-w-none pointer-events-none"><defs><linearGradient id="appR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3eefb"></stop><stop offset="1" stop-color="#8fb8e6"></stop></linearGradient></defs><path d="M290 -20 C160 100 200 180 200 360 S670 830 780 980 L780 -20 Z" fill="url(#appR)" fill-opacity="0.22" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path><path d="M368 -20 C238 100 292 180 292 360 S650 700 780 850 L780 -20 Z" fill="url(#appR)" fill-opacity="0.34" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path><path d="M446 -20 C316 100 384 180 384 360 S630 570 780 720 L780 -20 Z" fill="url(#appR)" fill-opacity="0.46" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path><path d="M524 -20 C394 100 476 180 476 360 S610 440 780 590 L780 -20 Z" fill="url(#appR)" fill-opacity="0.58" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path></svg>
    <svg aria-hidden="true" viewBox="0 0 1000 640" class="absolute left-0 bottom-0 w-[1000px] h-[640px] max-w-none pointer-events-none"><defs><linearGradient id="appL" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eaf2fc"></stop><stop offset="1" stop-color="#9cc0ea"></stop></linearGradient></defs><path d="M-20 240 C150 280 378 480 900 660 L-20 660 Z" fill="url(#appL)" fill-opacity="0.20" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path><path d="M-20 310 C150 350 309 502 735 660 L-20 660 Z" fill="url(#appL)" fill-opacity="0.32" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path><path d="M-20 380 C150 420 239 524 570 660 L-20 660 Z" fill="url(#appL)" fill-opacity="0.44" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path><path d="M-20 450 C150 490 170 546 405 660 L-20 660 Z" fill="url(#appL)" fill-opacity="0.56" stroke="#ffffff" stroke-opacity=".9" stroke-width="1.6"></path></svg>
@endif
</div>

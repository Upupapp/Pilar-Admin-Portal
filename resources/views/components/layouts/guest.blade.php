@props(['title' => 'Welcome', 'image' => 'pilar-aerial.jpg', 'fullscreen' => false, 'langSwitch' => true, 'variant' => 'default'])
<!DOCTYPE html>
<html lang="en" class="h-full">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>{{ $title }} — Pilar LGU Portal</title>
    <link rel="icon" href="{{ asset('images/pilar/pilar-seal-64.png') }}">
    @vite(['resources/css/app.css', 'resources/js/app.js'])
    @if ($variant === 'signin')
        {{-- The loading screen shows once per session: skip it before first paint on a return visit. --}}
        <script>try { if (sessionStorage.getItem('pilar.splash') === '1') document.documentElement.classList.add('splash-seen'); } catch (e) {}</script>
    @endif
</head>
<body class="h-full font-sans antialiased {{ $fullscreen ? 'overflow-hidden' : '' }}">
    {{-- First on the page: a keyboard or screen-reader user jumps past the navigation (WCAG 2.4.1, 2026-10-17). --}}
    <a href="#main-content" class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-xl focus:bg-white focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-brand-700 focus:shadow-lg focus:outline-none focus:ring-4 focus:ring-brand-200"><span x-text="$store.lang.current === 'en' ? 'Skip to content' : 'Lumaktaw sa nilalaman'">Lumaktaw sa nilalaman</span></a>
    @if ($variant === 'signin')
    {{-- The sign-in (redesign 2026-12): the loading screen first, then the
         photo on the left and a light panel on the right with the form, the
         seal's flag stripe and the layered background curves. --}}
    <x-ui.splash />
    <div class="{{ $fullscreen ? 'h-[calc(100vh/var(--ui-zoom))] overflow-hidden' : 'min-h-[calc(100vh/var(--ui-zoom))]' }} flex">
        <div class="hidden lg:flex flex-1 relative overflow-hidden">
            <img
                src="{{ asset('images/pilar/' . $image) }}"
                alt=""
                class="absolute inset-0 w-full h-full object-cover object-[center_30%]"
            >
            <div class="absolute inset-0 bg-[linear-gradient(180deg,rgb(0_18_46/0)_26%,rgb(0_18_46/.72)_52%,rgb(0_18_46/.94)_74%,rgb(0_18_46/.97)_100%)]" aria-hidden="true"></div>
            <div class="absolute inset-x-0 bottom-0 h-1 seal-stripe" aria-hidden="true"></div>

            <div class="relative z-10 mt-auto w-full px-14 pt-12 pb-[52px] text-white">
                <div class="flex items-center gap-4 animate-fade-up">
                    <img src="{{ asset('images/pilar/pilar-seal.png') }}" class="w-20 h-20 p-[3px] rounded-full bg-white object-cover shrink-0" alt="Municipality of Pilar seal">
                    <div>
                        <p class="text-2xl font-bold leading-tight">Municipality of Pilar</p>
                        <p class="mt-1 text-[14px] font-medium text-white/90">Province of Sorsogon</p>
                    </div>
                </div>
                <p class="mt-7 max-w-[540px] font-display text-3xl leading-[1.375] animate-fade-up" style="animation-delay: 80ms">One platform for every resident, family, and frontliner of Pilar.</p>
                <p class="mt-3 max-w-[460px] text-[14px] leading-relaxed text-white/80 animate-fade-up" style="animation-delay: 120ms">Request documents, follow up assistance programs, and stay informed on municipal announcements — all in one place.</p>
                <p class="mt-[22px] pt-[18px] border-t border-white/20 text-[12.5px] text-white/75 animate-fade-up" style="animation-delay: 160ms">49 barangays · 76,900+ residents · LGU Digital Platform</p>
            </div>
        </div>

        <div class="signin relative isolate w-full lg:w-[min(560px,calc(42vw/var(--ui-zoom)))] lg:min-w-[440px] shrink-0 flex flex-col justify-between gap-8 px-6 py-10 sm:px-14 bg-[#f5f8fc] {{ $fullscreen ? 'h-full overflow-y-auto scrollbar-thin' : '' }}">
            <x-ui.canvas-sheets variant="panel" />
            <div class="absolute inset-x-0 top-0 h-1 seal-stripe" aria-hidden="true"></div>

            <div class="w-full max-w-[400px] mx-auto">
                <p class="text-[14px] font-bold text-ink">Pilar Admin Portal</p>
                <p class="mt-0.5 text-[12px] text-ink-muted">Municipality of Pilar · Sorsogon</p>
            </div>

            <main id="main-content" tabindex="-1" class="focus:outline-none w-full max-w-[400px] mx-auto">
                {{ $slot }}
            </main>

            <div class="w-full max-w-[400px] mx-auto flex items-start gap-3 rounded-[14px] bg-[#f1f6fc] border border-[#dde7f3] px-4 py-3.5">
                <span class="w-8 h-8 rounded-[10px] bg-brand-100 text-brand-600 grid place-items-center shrink-0"><i data-lucide="building-2" class="w-4 h-4"></i></span>
                <p class="text-[12.5px] leading-relaxed text-ink-body"><strong class="font-bold text-ink">No account yet?</strong> Personnel accounts cannot self-register. Contact the ICT Office for access.</p>
            </div>
        </div>
    </div>
    @else
    <div class="{{ $fullscreen ? 'h-[calc(100vh/var(--ui-zoom))] overflow-hidden' : 'min-h-[calc(100vh/var(--ui-zoom))]' }} flex" x-data="{ time: '' }" x-init="const tick = () => time = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }); tick(); setInterval(tick, 30000)">
        <div class="hidden lg:flex lg:w-[46%] relative overflow-hidden shrink-0">
            <img
                src="{{ asset('images/pilar/' . $image) }}"
                alt="Municipality of Pilar"
                class="absolute inset-0 w-full h-full object-cover object-[center_30%]"
            >
            <div class="absolute inset-0 bg-gradient-to-b from-navy-950/85 via-navy-900/40 to-navy-950/90"></div>
            <div class="absolute inset-0 bg-grid-dots opacity-20"></div>
            <div class="absolute inset-x-0 bottom-0 h-1.5 seal-stripe" aria-hidden="true"></div>

            <div class="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-brand-500/25 blur-3xl animate-blob-float"></div>
            <div class="absolute bottom-0 -left-16 w-72 h-72 rounded-full bg-gold-400/25 blur-3xl animate-blob-float" style="animation-delay: -4s"></div>

            <div class="relative z-10 flex flex-col justify-between p-12 text-white w-full">
                <div class="flex items-center justify-between animate-fade-up">
                    <div class="flex items-center gap-3">
                        <img src="{{ asset('images/pilar/pilar-seal-128.png') }}" class="w-12 h-12 rounded-full ring-2 ring-white/25 object-cover" alt="Municipal Seal">
                        <div>
                            <p class="font-semibold leading-tight">Municipality of Pilar</p>
                            <p class="text-xs text-white/60">Province of Sorsogon</p>
                        </div>
                    </div>
                    <div class="hidden xl:flex items-center gap-1.5 text-[10.5px] font-mono text-white/50 tabular-nums" x-text="time"></div>
                </div>

                <div class="animate-fade-up" style="animation-delay: 100ms">
                    <p class="font-display text-3xl leading-snug max-w-md [text-shadow:0_2px_14px_rgb(0_0_0/0.5)]"><x-ui.t fil="Iisang plataporma para sa bawat residente, pamilya, at frontliner ng Pilar." en="One platform for every resident, family, and frontliner of Pilar." /></p>
                    <p class="text-white/60 text-sm mt-4 max-w-sm"><x-ui.t fil="Humiling ng dokumento, subaybayan ang mga programang tulong, at manatiling updated sa mga anunsyo ng munisipyo — lahat sa iisang lugar." en="Request documents, follow up assistance programs, and stay informed on municipal announcements — all in one place." /></p>
                </div>

                <div class="flex items-center gap-6 text-xs text-white/50 animate-fade-up" style="animation-delay: 200ms">
                    <span>49 Barangays</span>
                    <span class="w-1 h-1 rounded-full bg-white/30"></span>
                    <span>76,900+ Residents</span>
                    <span class="w-1 h-1 rounded-full bg-white/30"></span>
                    <span>LGU Digital Platform</span>
                </div>
            </div>
        </div>

        {{-- Clay design (STYLE_GUIDE §2): the washed canvas, the form on a glass card. --}}
        {{-- With the language switch, the top padding clears it (top-4/6 + its 44px height) so the card never slides under it. --}}
        <div class="relative flex-1 flex items-center justify-center p-5 sm:p-8 {{ $langSwitch ? 'pt-20 sm:pt-24' : '' }} canvas-washed {{ $fullscreen ? 'h-full overflow-hidden' : '' }}">

            @if ($langSwitch)
                {{-- Choose the language before signing in (live test 2026-10-07,
                     UX-6): the only switch used to be in Settings, after sign-in. --}}
                <div class="absolute top-4 right-4 sm:top-6 sm:right-6 z-10 inline-flex p-1 rounded-2xl surface-pressed-sm text-[12.5px] font-semibold" role="group" aria-label="Wika / Language">
                    <button type="button" @click="$store.lang.set('fil')" :aria-pressed="$store.lang.current !== 'en'"
                        :class="$store.lang.current !== 'en' ? 'bg-white/85 text-brand-600 font-bold shadow-[0_1px_2px_rgb(11_23_48/.08)]' : 'text-ink-muted hover:text-ink'" class="px-3.5 py-2 rounded-xl transition-all duration-200">Filipino</button>
                    <button type="button" @click="$store.lang.set('en')" :aria-pressed="$store.lang.current === 'en'"
                        :class="$store.lang.current === 'en' ? 'bg-white/85 text-brand-600 font-bold shadow-[0_1px_2px_rgb(11_23_48/.08)]' : 'text-ink-muted hover:text-ink'" class="px-3.5 py-2 rounded-xl transition-all duration-200">English</button>
                </div>
            @endif
            <main id="main-content" tabindex="-1" class="focus:outline-none w-full max-w-md animate-fade-up surface-glass rounded-[32px] p-7 sm:p-9 {{ $fullscreen ? 'max-h-full overflow-y-auto scrollbar-thin' : '' }}">
                {{ $slot }}
            </main>
        </div>
    </div>

    @endif

    <x-ui.toast-container />
</body>
</html>

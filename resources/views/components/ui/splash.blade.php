{{-- The loading screen before the sign-in (redesign 2026-12): the seal fades
     in while contour-shaped rings ripple out from it, the portal's name rises
     under it and a flag-coloured bar slides along a track. Shown once per
     browser session; it leaves when the page has loaded and has been up at
     least 1.6 s (0.6 s with reduced motion). Without JavaScript a CSS
     animation fades it out on its own, so it can never cover the page. --}}
<div
    x-data="{
        show: true,
        init() {
            let seen = false;
            try { seen = sessionStorage.getItem('pilar.splash') === '1'; } catch (e) {}
            if (seen) { this.show = false; return; }
            const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const started = performance.now();
            const leave = () => setTimeout(() => {
                this.show = false;
                try { sessionStorage.setItem('pilar.splash', '1'); } catch (e) {}
            }, Math.max(0, (reduced ? 600 : 1600) - (performance.now() - started)));
            document.readyState === 'complete' ? leave() : window.addEventListener('load', leave, { once: true });
        },
    }"
    x-show="show"
    x-transition:leave="transition-opacity duration-[400ms] ease-exit"
    x-transition:leave-start="opacity-100"
    x-transition:leave-end="opacity-0"
    class="splash fixed inset-0 z-[300] isolate overflow-hidden flex flex-col items-center justify-center px-6 py-12 bg-[#f5f8fc]"
    role="status"
    aria-label="Pilar Admin Portal is loading"
>
    <x-ui.canvas-sheets variant="splash" />
    <div class="absolute inset-x-0 top-0 h-1 seal-stripe" aria-hidden="true"></div>

    <div class="relative w-[340px] h-[340px] max-w-[80vw] max-h-[80vw] grid place-items-center">
        <svg aria-hidden="true" viewBox="0 0 340 340" class="absolute inset-0 w-full h-full overflow-visible"><path class="splash-ripple" style="animation-delay: 0.0s" d="M263.2 170.0 C263.3 175.3 262.2 180.8 261.0 186.1 C259.9 191.3 258.0 196.4 256.1 201.4 C254.2 206.3 252.1 211.3 249.6 216.0 C247.1 220.7 244.4 225.4 241.0 229.6 C237.6 233.7 233.7 237.7 229.3 240.7 C225.0 243.7 219.8 246.1 214.8 247.6 C209.8 249.2 204.3 249.7 199.1 250.1 C194.0 250.5 188.9 249.9 184.1 249.9 C179.2 249.9 174.7 249.6 170.0 249.8 C165.3 250.1 160.7 250.8 155.7 251.2 C150.7 251.7 145.3 252.6 140.0 252.5 C134.6 252.4 128.7 252.2 123.5 250.6 C118.3 249.0 112.9 246.4 108.7 243.0 C104.6 239.6 101.0 234.8 98.4 230.1 C95.8 225.3 94.4 219.6 93.1 214.4 C91.9 209.2 91.6 203.8 90.9 198.8 C90.3 193.7 89.9 189.0 89.3 184.2 C88.7 179.4 87.8 174.8 87.2 170.0 C86.7 165.2 85.9 160.2 85.9 155.2 C86.0 150.2 86.3 144.9 87.6 140.0 C88.8 135.1 90.8 130.2 93.2 125.7 C95.7 121.2 98.9 117.0 102.2 113.1 C105.4 109.1 109.1 105.5 112.8 101.9 C116.6 98.2 120.4 94.6 124.5 91.2 C128.7 87.8 133.0 84.2 137.8 81.5 C142.6 78.8 147.8 76.1 153.2 74.8 C158.6 73.5 164.5 73.0 170.0 73.8 C175.5 74.6 181.1 76.9 185.9 79.7 C190.8 82.4 195.1 86.6 199.0 90.3 C202.9 94.1 205.9 98.5 209.2 102.1 C212.4 105.8 215.2 109.1 218.5 112.2 C221.9 115.2 225.4 117.5 229.3 120.3 C233.1 123.0 237.6 125.4 241.6 128.7 C245.5 131.9 249.9 135.5 253.1 139.7 C256.3 144.0 259.2 148.9 260.9 154.0 C262.6 159.0 263.2 164.7 263.2 170.0Z"></path><path class="splash-ripple" style="animation-delay: 0.9s" d="M261.8 170.0 C261.6 175.3 261.2 180.7 260.4 185.9 C259.6 191.2 258.7 196.6 257.0 201.7 C255.3 206.7 253.2 211.9 250.3 216.3 C247.3 220.8 243.5 224.9 239.4 228.2 C235.3 231.6 230.3 234.1 225.6 236.2 C220.8 238.3 215.7 239.5 211.0 241.0 C206.3 242.4 201.8 243.4 197.3 244.9 C192.8 246.5 188.7 248.3 184.1 250.2 C179.6 252.1 175.0 254.6 170.0 256.3 C165.0 258.0 159.5 260.0 154.0 260.5 C148.6 261.0 142.7 260.8 137.5 259.4 C132.3 257.9 127.1 255.0 122.9 251.6 C118.6 248.2 115.1 243.5 112.1 239.0 C109.1 234.5 106.9 229.4 104.7 224.8 C102.5 220.1 100.8 215.6 98.8 211.1 C96.7 206.7 94.6 202.6 92.6 198.2 C90.6 193.8 88.2 189.4 86.6 184.7 C85.0 180.0 83.4 175.0 82.8 170.0 C82.2 165.0 82.2 159.7 82.9 154.6 C83.5 149.6 85.1 144.6 86.9 139.7 C88.6 134.9 90.9 130.3 93.3 125.7 C95.6 121.1 98.1 116.6 100.9 112.0 C103.7 107.5 106.5 102.7 110.0 98.5 C113.5 94.3 117.4 89.8 121.8 86.6 C126.3 83.4 131.6 80.5 136.9 79.1 C142.2 77.7 148.3 77.4 153.8 78.1 C159.3 78.8 165.0 81.1 170.0 83.3 C175.0 85.5 179.5 88.8 183.9 91.4 C188.2 94.0 191.9 96.7 195.9 98.8 C200.0 100.8 203.9 102.2 208.2 103.8 C212.6 105.3 217.4 106.2 222.1 107.9 C226.9 109.6 232.1 111.3 236.7 114.1 C241.2 116.8 245.7 120.3 249.2 124.3 C252.7 128.3 255.5 133.2 257.5 138.2 C259.5 143.1 260.5 148.6 261.2 153.9 C261.9 159.2 261.9 164.7 261.8 170.0Z"></path><path class="splash-ripple" style="animation-delay: 1.8s" d="M262.5 170.0 C262.7 175.3 262.6 180.9 261.5 186.1 C260.4 191.3 258.5 196.7 255.9 201.3 C253.3 205.9 249.6 210.2 245.9 213.8 C242.2 217.5 237.7 220.4 233.6 223.3 C229.5 226.2 225.3 228.5 221.4 231.2 C217.5 234.0 214.0 236.7 210.3 239.8 C206.6 242.9 203.1 246.5 199.0 249.7 C194.9 253.0 190.6 256.7 185.7 259.2 C180.9 261.7 175.4 263.9 170.0 264.6 C164.6 265.3 158.7 264.9 153.5 263.4 C148.3 261.9 143.2 258.9 138.8 255.8 C134.3 252.8 130.5 248.6 126.8 244.8 C123.1 241.1 120.1 237.1 116.8 233.4 C113.5 229.7 110.3 226.4 107.1 222.8 C103.8 219.2 100.3 215.9 97.2 212.0 C94.1 208.2 90.9 204.1 88.6 199.6 C86.2 195.2 84.3 190.3 83.1 185.3 C81.9 180.4 81.6 175.1 81.6 170.0 C81.6 164.9 82.3 159.8 83.0 154.7 C83.7 149.6 84.7 144.5 85.8 139.4 C87.0 134.2 88.1 128.9 89.9 123.8 C91.7 118.6 93.7 113.1 96.6 108.5 C99.6 103.8 103.3 99.0 107.6 95.6 C111.9 92.2 117.3 89.5 122.7 88.0 C128.0 86.6 134.2 86.4 139.7 86.7 C145.2 87.0 150.8 88.6 155.9 89.8 C160.9 90.9 165.4 92.6 170.0 93.5 C174.6 94.4 178.6 95.0 183.2 95.3 C187.7 95.5 192.3 95.0 197.2 95.2 C202.2 95.3 207.6 95.1 212.7 96.0 C217.9 96.9 223.4 98.3 228.2 100.7 C232.9 103.1 237.4 106.5 241.1 110.3 C244.8 114.1 247.8 118.9 250.3 123.6 C252.9 128.3 254.7 133.5 256.4 138.6 C258.0 143.6 259.3 148.8 260.3 154.1 C261.4 159.3 262.3 164.7 262.5 170.0Z"></path><path class="splash-ripple" style="animation-delay: 2.7s" d="M262.2 170.0 C261.5 175.3 259.7 180.6 257.5 185.4 C255.3 190.2 252.0 194.6 249.1 198.8 C246.1 202.9 242.6 206.4 239.6 210.2 C236.7 214.0 233.9 217.5 231.3 221.4 C228.6 225.4 226.4 229.6 223.6 233.9 C220.9 238.2 218.1 243.1 214.6 247.2 C211.0 251.2 206.8 255.4 202.1 258.2 C197.4 261.0 191.9 263.0 186.5 263.7 C181.2 264.4 175.3 263.7 170.0 262.5 C164.7 261.3 159.5 258.7 154.8 256.3 C150.0 254.0 145.7 251.0 141.4 248.5 C137.1 245.9 133.1 243.5 129.0 241.1 C124.8 238.7 120.5 236.6 116.4 233.9 C112.2 231.3 107.8 228.6 104.1 225.3 C100.3 222.0 96.7 218.1 93.9 214.0 C91.0 209.8 88.7 205.0 87.0 200.2 C85.2 195.4 84.1 190.4 83.1 185.3 C82.2 180.3 81.6 175.2 81.0 170.0 C80.5 164.8 79.9 159.5 79.8 154.1 C79.8 148.7 79.7 142.9 80.7 137.5 C81.7 132.1 83.2 126.3 85.9 121.4 C88.5 116.6 92.3 111.9 96.7 108.5 C101.0 105.0 106.6 102.5 111.8 100.7 C117.1 98.9 123.1 98.4 128.4 97.9 C133.6 97.3 138.8 97.6 143.5 97.2 C148.3 96.9 152.5 96.5 156.9 95.5 C161.3 94.6 165.4 93.0 170.0 91.6 C174.6 90.3 179.5 88.3 184.6 87.4 C189.7 86.4 195.3 85.6 200.5 86.1 C205.8 86.5 211.3 87.9 216.2 90.0 C221.0 92.1 225.6 95.4 229.7 98.9 C233.7 102.4 237.2 106.6 240.5 110.8 C243.8 115.1 246.7 119.6 249.4 124.2 C252.1 128.8 254.7 133.5 256.8 138.4 C258.8 143.4 260.7 148.6 261.6 153.8 C262.5 159.1 262.8 164.7 262.2 170.0Z"></path></svg>
        <img src="{{ asset('images/pilar/pilar-seal.png') }}" alt="Municipality of Pilar seal" class="splash-seal relative w-[152px] h-[152px] rounded-full bg-white shadow-[0_0_0_6px_#fff,0_8px_24px_rgb(23_102_196/.12)]">
    </div>

    <div class="splash-rise relative -mt-[22px] flex flex-col items-center text-center" style="animation-delay: .25s">
        <p class="text-[26px] font-extrabold tracking-[-.01em] text-ink">Pilar Admin Portal</p>
        <p class="mt-1.5 text-[14.5px] text-ink-muted">Municipality of Pilar · Province of Sorsogon</p>
    </div>

    <div class="splash-rise relative mt-9 flex flex-col items-center gap-3" style="animation-delay: .45s">
        <div role="progressbar" aria-label="Loading" class="relative w-60 h-1 rounded-full overflow-hidden bg-well">
            <div class="splash-bar absolute inset-y-0 left-0 w-2/5 rounded-full bg-[linear-gradient(90deg,#1766c4,#2e8b3a,#f9b233,#d90102)]"></div>
        </div>
        <p class="text-[13px] font-medium text-ink-muted">Loading the portal…</p>
    </div>

    <p class="splash-rise absolute inset-x-0 bottom-8 text-center text-[12.5px] text-ink-muted" style="animation-delay: .6s">LGU Digital Platform · for LGU personnel</p>
</div>

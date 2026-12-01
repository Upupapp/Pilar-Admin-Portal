<x-layouts.guest title="Page not found" image="pilar-aerial.jpg" fullscreen>
    {{-- Any address that is not a page lands here (netlify.toml). It used to be
         the welcome page with no explanation (live test 2026-10-07, PR-3). --}}
    <div class="lg:hidden flex items-center gap-3 mb-8">
        <img src="{{ asset('images/pilar/pilar-seal-128.png') }}" class="w-11 h-11 rounded-full ring-2 ring-slate-200 object-cover" alt="Seal">
        <div>
            <p class="font-semibold text-ink leading-tight">Municipality of Pilar</p>
            <p class="text-xs text-ink-muted">Province of Sorsogon</p>
        </div>
    </div>

    <div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mb-5">
        <i data-lucide="map-pin-off" class="w-6 h-6"></i>
    </div>
    <h1 class="text-2xl font-semibold text-ink">This page was not found</h1>
    <p class="text-ink-muted text-sm mt-2">The link may be old, or the address may have a typo.</p>

    <div class="mt-7 space-y-3">
        <a href="{{ route('admin.login') }}" class="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-white hover:border-brand-300 transition">
            <span class="font-medium text-ink">LGU Personnel sign-in</span>
            <i data-lucide="chevron-right" class="w-5 h-5 text-ink-faint"></i>
        </a>
        <a href="{{ route('admin.dashboard') }}" class="flex items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-white hover:border-brand-300 transition">
            <span class="font-medium text-ink">Dashboard</span>
            <i data-lucide="chevron-right" class="w-5 h-5 text-ink-faint"></i>
        </a>
    </div>
</x-layouts.guest>

{{-- Sakuna alerts in effect here (GET /admin/dashboard sakuna.alerts: not
     expired, aimed at everyone or this barangay). rows: an Alpine expression,
     the Overview's list by default. --}}
@props(['rows' => '(dash?.sakuna?.alerts || [])', 'title' => 'Sakuna alerts'])
<div {{ $attributes->merge(['class' => 'flex flex-col']) }}>
    {{-- A dark navy card (redesign 2026-12) so alerts stand apart from the
         glass cards around them. The tiles share the card's height. --}}
    <div class="h-full flex flex-col gap-3.5 rounded-[26px] p-5 text-white bg-[linear-gradient(165deg,#001b44_0%,#12397a_100%)] border border-white/10 shadow-[0_10px_26px_rgb(0_27_68/.22)]">
        <div class="flex items-center justify-between gap-3">
            <h3 class="flex items-center gap-2 text-lg font-extrabold"><i data-lucide="siren" class="w-[18px] h-[18px] text-gold-400"></i>{{ $title }}</h3>
            <span class="inline-flex items-center min-h-6 px-2.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-200 ring-1 ring-inset ring-rose-200/35" x-text="{{ $rows }}.length + ' in effect'"></span>
        </div>
        <div class="flex-1 flex flex-col gap-2.5">
            <template x-for="alert in {{ $rows }}" :key="alert.ref">
                <a href="{{ route('admin.sakuna.alerts') }}" class="flex-1 flex flex-col justify-center rounded-2xl bg-white/[.07] border border-white/10 px-3.5 py-3 hover:bg-white/[.11] transition-colors duration-200">
                    <span class="flex items-center justify-between gap-2">
                        <span class="inline-flex items-center min-h-[22px] px-2.5 rounded-full text-[11.5px] font-semibold" :class="{ Critical: 'bg-rose-500/25 text-rose-200', Warning: 'bg-orange-500/25 text-orange-200', Watch: 'bg-amber-500/25 text-amber-200', Advisory: 'bg-teal-500/25 text-teal-200', Information: 'bg-sky-500/25 text-sky-200' }[alert.level] || 'bg-white/15 text-white'" x-text="alert.level"></span>
                        <span class="text-xs text-[#a9b8dd]" x-text="alert.published_at ? new Date(alert.published_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''"></span>
                    </span>
                    <span class="mt-2 text-[14px] font-bold leading-snug" x-text="alert.title?.en"></span>
                    <span class="mt-0.5 text-[12.5px] text-[#c3cfea]" x-text="alert.type"></span>
                </a>
            </template>
            <p class="flex-1 grid place-items-center py-6 text-center text-sm text-[#c3cfea]" x-show="!{{ $rows }}.length">No alerts in effect.</p>
        </div>
        <a href="{{ route('admin.sakuna.alerts') }}" class="inline-flex items-center gap-1 text-[13.5px] font-bold text-gold-400 hover:text-gold-300">View All Alerts <i data-lucide="arrow-right" class="w-4 h-4"></i></a>
    </div>
</div>

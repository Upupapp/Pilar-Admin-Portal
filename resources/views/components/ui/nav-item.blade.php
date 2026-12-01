@props(['href' => '#', 'icon', 'label', 'labelEn' => null, 'active' => false, 'badge' => null, 'badgeBind' => null, 'badgeTitle' => null, 'dense' => false, 'moduleKey' => null, 'showIf' => null])

{{-- Light glass sidebar (redesign 2026-12): 40px items. The active one is a
     pale blue pill with a 3px blue bar on its left edge; the rest are ink text
     that darkens on hover. `dense` is still accepted; every item is one size. --}}
<a
    href="{{ $href }}"
    @if($active) aria-current="page" @endif
    class="group relative flex items-center gap-3 min-h-[40px] px-3 rounded-[14px] text-[14px] transition-colors duration-200
        {{ $active ? 'bg-brand-100 text-brand-700 font-bold' : 'text-ink-body font-semibold hover:bg-white/80 hover:text-ink' }}"
    :class="collapsed && 'justify-center px-0'"
    :title="collapsed ? (($store.lang.current === 'en' ? @js($labelEn ?? $label) : @js($label))) : ''"
    @if($showIf) x-show="{{ $showIf }}" x-cloak @elseif($moduleKey) x-show="$store.session.can('{{ $moduleKey }}')" x-cloak @endif
>
    @if($active)
        <span aria-hidden="true" class="absolute left-0 top-[9px] bottom-[9px] w-[3px] rounded-r-[3px] bg-brand-600"></span>
    @endif
    <i data-lucide="{{ $icon }}" class="w-[18px] h-[18px] shrink-0 {{ $active ? 'text-brand-700' : 'text-ink-muted group-hover:text-ink' }} transition-colors"></i>
    <span x-show="!collapsed" x-transition.opacity.duration.150ms class="truncate" x-text="$store.lang.current === 'en' ? @js($labelEn ?? $label) : @js($label)">{{ $label }}</span>
    {{-- badgeBind: a live count (an Alpine expression), hidden while it is
         unknown or zero. A count is a yellow clay pill, active or not. --}}
    @if($badgeBind)
        <span x-show="!collapsed && {{ $badgeBind }}" x-cloak x-text="{{ $badgeBind }}" @if($badgeTitle) :title="{{ $badgeTitle }}" :aria-label="{{ $badgeTitle }}" @endif class="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full clay-gold text-[11.5px] font-extrabold grid place-items-center"></span>
    @elseif($badge)
        <span x-show="!collapsed" class="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full clay-gold text-[11.5px] font-extrabold grid place-items-center">{{ $badge }}</span>
    @endif
</a>

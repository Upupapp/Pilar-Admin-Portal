{{-- Column chart of the dashboards (redesign 2026-12): the bars of "Requests
     filed, day by day" (stacked, the total on each column) and "Twelve months"
     (a pair per month). data: an Alpine expression for { labels: [...],
     series: [{ label, values, color }] }, the shape clay-trend takes. The
     chart fills the height its card gives it. initials: each label shown by
     its first letter (J F M ...). The last column is today's or this month's
     and its label is set in brand. --}}
@props(['data', 'label' => 'Column chart', 'stacked' => false, 'initials' => false, 'lastLabel' => null])

<div x-data="{
        get d() { const v = {{ $data }}; return { labels: (v && v.labels) || [], series: ((v && v.series) || []).filter(Boolean) }; },
        val(s, i) { return Number(s.values && s.values[i]) || 0; },
        total(i) { return this.d.series.reduce((n, s) => n + this.val(s, i), 0); },
        get max() {
            const n = this.d.labels.length;
            let m = 0;
            for (let i = 0; i < n; i++) m = Math.max(m, @js((bool) $stacked) ? this.total(i) : Math.max(0, ...this.d.series.map((s) => this.val(s, i))));
            return Math.max(1, m);
        },
        pct(v) { return (v / this.max) * 100; },
        get step() { return Math.max(1, Math.ceil(this.d.labels.length / 15)); },
        text(i) {
            const l = String(this.d.labels[i] ?? '');
            if (i === this.d.labels.length - 1 && @js($lastLabel)) return @js($lastLabel);
            return @js((bool) $initials) ? l.charAt(0) : l;
        },
        tip(i) { return this.d.labels[i] + ': ' + this.d.series.map((s) => s.label + ' ' + this.val(s, i).toLocaleString('en-PH')).join(' · '); },
     }"
     {{ $attributes->merge(['class' => 'flex-1 min-h-[200px] flex flex-col']) }}
     role="img" aria-label="{{ $label }}">
    <div class="relative flex-1 min-h-[150px]">
        {{-- Faint guide lines at a quarter, half and three quarters. --}}
        <div aria-hidden="true" class="absolute inset-0 flex flex-col justify-between pointer-events-none">
            <span class="border-t border-dashed border-brand-600/[.10]"></span>
            <span class="border-t border-dashed border-brand-600/[.10]"></span>
            <span class="border-t border-dashed border-brand-600/[.10]"></span>
            <span class="border-t border-brand-600/[.16]"></span>
        </div>
        <div class="absolute inset-0 flex items-end gap-[6px] pt-6">
            <template x-for="(l, i) in d.labels" :key="i">
                <div class="relative flex-1 min-w-0 h-full flex items-end justify-center" :title="tip(i)">
                    @if ($stacked)
                        <div class="relative w-full max-w-[38px] h-full flex flex-col-reverse">
                            <template x-for="s in d.series" :key="s.label">
                                <div class="w-full first:rounded-b-[4px] last:rounded-t-[8px] transition-[height] duration-[600ms] ease-standard" :style="'height:' + pct(val(s, i)) + '%;background:' + s.color"></div>
                            </template>
                            <span x-show="total(i)" class="absolute left-1/2 -translate-x-1/2 text-[10.5px] font-bold text-ink-body tabular-nums" :style="'bottom:' + pct(total(i)) + '%;margin-bottom:4px'" x-text="total(i)"></span>
                        </div>
                    @else
                        <div class="w-full max-w-[40px] h-full flex items-end justify-center gap-[3px]">
                            <template x-for="s in d.series" :key="s.label">
                                <div class="flex-1 rounded-t-[6px] transition-[height] duration-[600ms] ease-standard" :style="'height:' + Math.max(val(s, i) ? 1.5 : 0, pct(val(s, i))) + '%;background:' + s.color"></div>
                            </template>
                        </div>
                    @endif
                </div>
            </template>
        </div>
    </div>
    <div class="mt-2 flex gap-[6px]">
        <template x-for="(l, i) in d.labels" :key="i">
            <span class="flex-1 min-w-0 text-center text-[11px] font-semibold tabular-nums truncate"
                  :class="i === d.labels.length - 1 ? 'text-brand-600 font-bold' : 'text-ink-muted'"
                  x-text="(i % step === 0 || i === d.labels.length - 1) ? text(i) : ''"></span>
        </template>
    </div>
</div>

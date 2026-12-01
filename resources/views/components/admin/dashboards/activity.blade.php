{{-- Recent activity, on every dashboard view: the audit entries GET
     /admin/dashboard sends (dash, the Overview's x-data, the parent of every
     view). An account that cannot open Audit Logs gets only its own actions
     (activities_scope own, 18 Nov): "Your recent activity", and no View All
     to a page it cannot open. --}}
<div {{ $attributes->merge(['class' => 'flex flex-col']) }}>
    <x-ui.card class="h-full flex flex-col gap-2">
        <div class="flex items-center justify-between gap-3">
            <h3 class="text-lg font-extrabold text-ink" x-text="activityTitle">Recent activity</h3>
            <a x-show="mayAudit" x-cloak href="{{ route('admin.audit-logs') }}" class="text-[13.5px] font-bold text-brand-600 hover:text-brand-700">View All</a>
        </div>
        {{-- The rows spread to the card's height (redesign 2026-12). --}}
        <ol class="flex-1 flex flex-col justify-between gap-1 list-none m-0 p-0">
            <template x-for="(activity, i) in (dash?.activities || []).slice(0, 6)" :key="i">
                <li class="flex items-start gap-3 px-1 py-2.5" :class="i && 'border-t border-brand-600/[.08]'">
                    <span class="w-[34px] h-[34px] rounded-[11px] bg-brand-100 grid place-items-center text-brand-600 shrink-0">
                        <i :data-lucide="activityIcon(activity)" class="w-4 h-4"></i>
                    </span>
                    <div class="min-w-0">
                        {{-- In words: a failed sign-in read 'null — auth.login_failed' (QA run 2026-10-05). --}}
                        <p class="text-[13.5px] leading-snug text-ink"><span class="font-bold" x-text="activity.actor || 'System'"></span> <span x-text="activity.summary || activity.action"></span></p>
                        <p class="text-xs text-ink-muted mt-0.5 break-words"><span x-text="[moduleLabel(activity.module), activity.target].filter(Boolean).join(' · ')"></span><span x-show="activity.at" x-text="' · ' + new Date(activity.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })"></span></p>
                    </div>
                </li>
            </template>
            <li class="flex-1 surface-pressed rounded-2xl px-4 py-5 text-center grid place-content-center" x-show="dash && !(dash.activities || []).length">
                <span class="mx-auto mb-2 w-10 h-10 rounded-full bg-brand-100 text-brand-600 grid place-items-center"><i data-lucide="history" class="w-5 h-5"></i></span>
                <span class="block text-[14.5px] font-bold text-ink">No recent activity.</span>
                <span class="block mt-1 text-[12.5px] text-ink-muted">What you and your team do in the portal shows here.</span>
            </li>
            <li x-show="!dash" class="space-y-3 py-2">
                <x-ui.skeleton class="h-4 w-3/4" /><x-ui.skeleton class="h-4 w-2/3" /><x-ui.skeleton class="h-4 w-1/2" />
            </li>
        </ol>
    </x-ui.card>
</div>

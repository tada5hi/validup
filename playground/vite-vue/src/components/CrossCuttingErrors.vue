<!--
  Copyright (c) 2026.
  Author Peter Placzek (tada5hi)
  For the full copyright and license information,
  view the LICENSE file that was distributed with this source code.
-->
<script setup lang="ts">
import type { IssueItem } from '@ebec/core';
import { formatIssueMessage } from 'validup';

defineProps<{ issues: IssueItem[] }>();
</script>

<template>
    <div
        v-if="issues.length"
        class="cross-cutting"
    >
        <strong>Cannot submit:</strong>
        <ul>
            <li
                v-for="(issue, i) in issues"
                :key="i"
            >
                {{ formatIssueMessage(issue) }}
            </li>
        </ul>
    </div>
</template>

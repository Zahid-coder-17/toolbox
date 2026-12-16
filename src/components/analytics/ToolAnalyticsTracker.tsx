'use client';

import React, { useEffect } from 'react';
import { trackToolView } from '@/lib/analytics';
import { ToolDefinition } from '@/config/tools';
import { ToolCard } from '@/components/ui/tool-card';

export function ToolAnalyticsTracker({
  toolId,
}: {
  toolId: string;
  toolName?: string;
  category?: string;
}) {
  useEffect(() => {
    trackToolView(toolId);
  }, [toolId]);

  return null;
}

export function RelatedToolLink({
  relatedTool,
}: {
  currentToolId?: string;
  relatedTool: ToolDefinition;
}) {
  return (
    <div>
      <ToolCard tool={relatedTool} />
    </div>
  );
}

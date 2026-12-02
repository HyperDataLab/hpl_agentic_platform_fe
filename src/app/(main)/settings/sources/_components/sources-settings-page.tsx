"use client";

import { BookOpen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSourceSettingsQuery } from "@/hooks/use-source-settings";

import { SettingsShell } from "../../_components/settings-shell";
import { SourceCard } from "./source-card";

function SourceList() {
  const { data, isPending, isError, isFetching, refetch } = useSourceSettingsQuery();

  if (isPending)
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <span className="sr-only">Loading the literature sources</span>
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );

  if (isError || !data.length)
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <BookOpen />
          </EmptyMedia>
          <EmptyTitle>No sources to show</EmptyTitle>
          <EmptyDescription>
            {isError ? "Try again in a moment." : "The worker lists no literature sources yet."}
          </EmptyDescription>
        </EmptyHeader>
        {isError && (
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
              {isFetching && <Spinner />}
              Try again
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );

  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground text-sm">
        Runs try a source's accounts from the top, and move to the next one when that source hits its rate limit.
      </p>
      {data.map((source) => (
        <SourceCard key={source.id} source={source} />
      ))}
    </div>
  );
}

export function SourcesSettingsPage() {
  return (
    <SettingsShell
      title="Literature sources"
      description="The API keys and emails runs use to search the literature. They are saved on the server, for every run."
    >
      <SourceList />
    </SettingsShell>
  );
}

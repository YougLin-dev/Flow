import { cleanup, computed, keymap, signal, Text, token, View } from "nsh";
import { Button, Command, Dialog, type CommandItem, type CommandRef } from "nsh/base";
import type { SearchHit } from "../../flow/shared";
import type { SearchFilter } from "./search-filters";

const SEARCH_DELAY_MS = 120;

export interface SearchPaletteProps {
  /** The type filters the palette offers; the first is the unfiltered one. */
  filters: readonly SearchFilter[];
  /** Runs the document search for the current query and filter. */
  search: (query: string, kind: string | null) => Promise<SearchHit[]>;
  /** The user dismissed the palette (Escape, backdrop or a close attempt). */
  onClose: () => void;
  /** The user chose a hit; the page reveals it. */
  onSelect: (hit: SearchHit) => void;
}

/**
 * The command palette: type to search the document, pick a card to reveal it.
 * NSH's `Command` owns the search field, the highlighted row, the keys and the
 * list of rows; the app answers the query with its own document search.
 */
export function SearchPalette(props: SearchPaletteProps) {
  const query = signal("");
  const kind = signal<string | null>(props.filters[0]?.kind ?? null);
  const results = signal<SearchHit[]>([]);
  const loading = signal(false);
  const failed = signal(false);
  // The rows are drawn from the hits the command's items name.
  const hits = computed(() => new Map(results().map((hit) => [hit.id, hit])));

  let timer: number | null = null;
  let generation = 0;
  let disposed = false;
  let command: CommandRef | null = null;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const execute = async (value: string, filter: string | null): Promise<void> => {
    const current = ++generation;
    try {
      const found = await props.search(value, filter);
      if (disposed || current !== generation) return;
      results.set(found);
    } catch (error) {
      if (disposed || current !== generation) return;
      console.error("Flow could not search the document", error);
      failed.set(true);
      results.set([]);
    } finally {
      if (!disposed && current === generation) loading.set(false);
    }
  };

  const request = (value: string, filter: string | null): void => {
    clearTimer();
    generation += 1;
    const trimmed = value.trim();
    // Rows from the previous query or filter must not stay clickable while
    // the next search is debouncing.
    results.set([]);
    if (trimmed === "") {
      loading.set(false);
      failed.set(false);
      return;
    }
    loading.set(true);
    failed.set(false);
    timer = setTimeout(() => {
      timer = null;
      void execute(trimmed, filter);
    }, SEARCH_DELAY_MS);
  };

  const changeQuery = (value: string): void => {
    query.set(value);
    request(value, kind());
  };

  const chooseKind = (next: string | null): void => {
    kind.set(next);
    request(query(), next);
    // The palette's keys live in the search field, and a pressed filter has
    // the keyboard now: give it back.
    command?.focus();
  };

  const choose = (id: string): void => {
    const hit = hits().get(id);
    if (hit) props.onSelect(hit);
  };

  cleanup(() => {
    disposed = true;
    clearTimer();
    // NSH keeps a component's owner, and the key bindings it holds, until
    // the garbage collector finalizes its node. A ref the app still holds
    // would keep this palette's keys in the keymap after it is gone, where
    // its Escape would swallow the app's own.
    command = null;
  });

  const emptyLabel = (): string => {
    if (failed()) return "Search failed";
    if (query().trim() === "") return "Search titles, bodies and tags";
    return "No cards match";
  };

  const resultLabel = (): string => {
    if (failed() || loading() || query().trim() === "") return "";
    const count = results().length;
    if (count === 0) return "No results";
    return count === 1 ? "1 result" : `${count} results`;
  };

  return (
    <Dialog
      testID="search-dialog"
      animation="fade"
      presentation="fullScreen"
      onOpenChange={(event) => {
        if (!event.open) props.onClose();
      }}
      class="mx-auto mt-24 w-11/12 max-w-xl overflow-hidden rounded-(--radius) border border-border bg-popover"
      backdropStyle={{ backgroundColor: token("background"), opacity: 0.7 }}
    >
      <Command
        ref={(node) => {
          command = node;
        }}
        items={results().map(hitItem)}
        query={query()}
        filterable={false}
        autoFocus
        loading={loading()}
        placeholder="Search cards…"
        accessibilityLabel="Search results"
        searchAccessibilityLabel="Search cards"
        searchBarClass="flex-row items-center gap-2 border-b border-border px-4"
        searchClass="flex-1 px-1 py-3 text-sm text-popover-foreground placeholder:text-muted-foreground"
        listClass="max-h-80"
        itemClass="mx-1 rounded-md px-3 py-2 hover:bg-muted focus:bg-muted active:bg-accent"
        header={
          <View class="flex-row items-center gap-1 border-b border-border px-3 py-2">
            {props.filters.map((filter) => (
              <Button
                testID={`search-filter-${filter.kind ?? "all"}`}
                selected={filter.kind === kind()}
                onPress={() => chooseKind(filter.kind)}
                class="rounded-full px-2.5 py-1 active:bg-muted focus:bg-accent selected:bg-muted"
              >
                <Text
                  classList={{
                    "text-xs": true,
                    "font-medium text-card-foreground": filter.kind === kind(),
                    "text-muted-foreground": filter.kind !== kind(),
                  }}
                >
                  {filter.label}
                </Text>
              </Button>
            ))}
          </View>
        }
        searchPrefix={<Text class="text-sm font-medium text-muted-foreground">Search</Text>}
        searchSuffix={
          <Text class="text-xs text-muted-foreground">
            {loading() ? "Searching…" : keymap.label("escape")}
          </Text>
        }
        empty={
          <View class="items-center justify-center px-4 py-12">
            <Text class="text-sm text-muted-foreground">{emptyLabel()}</Text>
          </View>
        }
        footer={
          <View class="flex-row items-center justify-between border-t border-border px-3 py-2">
            <Text class="text-xs text-muted-foreground">{resultLabel()}</Text>
            <Text class="text-xs text-muted-foreground">↑↓ navigate · Enter open · Esc close</Text>
          </View>
        }
        renderItem={(entry) => {
          const hit = hits().get(entry.id);
          if (!hit) return <View />;
          return (
            <View testID={`search-result-${hit.id}`} class="flex-row items-start gap-2">
              <View class="flex-1 gap-0.5">
                <Text class="text-sm font-medium text-popover-foreground">{hit.title}</Text>
                <Text class="line-clamp-2 text-xs text-muted-foreground">
                  {snippet(hit.snippet)}
                </Text>
              </View>
              <Text class="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                {kindLabel(hit.kind)}
              </Text>
            </View>
          );
        }}
        onQueryChange={(event) => changeQuery(event.query)}
        onSelect={(event) => choose(event.id)}
        onCancel={() => props.onClose()}
      />
    </Dialog>
  );
}

/** A hit as a command: its id, and what a screen reader calls its row. */
function hitItem(hit: SearchHit): CommandItem {
  return { id: hit.id, label: hitLabel(hit) };
}

/**
 * What a row is called: the card's title, else the start of its text, else
 * its kind, so a card without a title is never an unnamed option.
 */
function hitLabel(hit: SearchHit): string {
  const title = hit.title.trim();
  if (title !== "") return title;
  const text = snippet(hit.snippet);
  return text === "" ? kindLabel(hit.kind) : text.slice(0, 80);
}

function snippet(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function kindLabel(kind: string): string {
  return kind.length === 0 ? "Card" : kind.charAt(0).toUpperCase() + kind.slice(1);
}

export interface DisclosureOptions {
  collapsible: boolean;
}

export type Binding = {
  details: HTMLDetailsElement;
  name: string | null;
  panel: HTMLElement;
  summary: HTMLElement;
};

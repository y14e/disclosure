import { onAnimationsEnd } from '@y14e/animation';
import { restoreAttributes, saveAttributes } from '@y14e/attribute-utils';
import { defaults } from './defaults';
import { resolveOptions } from './options';
import type { Binding, DisclosureOptions as Options } from './types';

export class Disclosure {
  static defaults: Partial<Options> = {};

  #element!: HTMLElement;
  #settings!: Options;
  #detailsElements!: HTMLDetailsElement[];
  #summaryElements!: HTMLElement[];
  #panelElements!: HTMLElement[];
  #bindings = new WeakMap<HTMLElement, Binding>();
  #controller: AbortController | null = null;
  #observers: MutationObserver[] = [];
  #isDestroyed = false;

  constructor(element: HTMLElement, options: Partial<Options> = {}) {
    if (!(element instanceof HTMLElement)) {
      throw new TypeError('Invalid element');
    }

    if (element.hasAttribute('data-disclosure-initialized')) {
      console.warn('Already initialized');
      return;
    }

    this.#element = element;
    this.#settings = resolveOptions(resolveOptions(defaults, Disclosure.defaults), options);
    const NOT_NESTED = ':not(:scope summary + * *)';
    this.#detailsElements = [
      ...this.#element.querySelectorAll<HTMLDetailsElement>(`details${NOT_NESTED}`),
    ];

    if (!this.#detailsElements.length) {
      console.warn('Missing <details> elements');
      return;
    }

    this.#summaryElements = [
      ...this.#element.querySelectorAll<HTMLElement>(`summary${NOT_NESTED}`),
    ];

    if (!this.#summaryElements.length) {
      console.warn('Missing <summary> elements');
      return;
    }

    this.#panelElements = [
      ...this.#element.querySelectorAll<HTMLElement>(`summary${NOT_NESTED} + *`),
    ];

    if (!this.#panelElements.length) {
      console.warn('Missing panel elements');
      return;
    }

    this.#detailsElements.forEach((details, i) => {
      const summary = this.#summaryElements[i];
      const panel = this.#panelElements[i];

      if (!summary || !panel) {
        return;
      }

      const binding = { details, name: details.name, panel, summary };

      for (const element of [details, summary, panel]) {
        this.#bindings.set(element, binding);
      }
    });

    this.#initialize();
  }

  close(details: HTMLDetailsElement): void {
    this.#toggle(details, false);
  }

  destroy(): void {
    if (this.#isDestroyed) {
      return;
    }

    this.#isDestroyed = true;
    this.#controller?.abort();
    this.#controller = null;
    this.#observers.forEach((v) => v.disconnect());
    this.#observers.length = 0;

    for (const details of this.#detailsElements) {
      details.removeAttribute('data-closed');
      details.removeAttribute(`data-open`);
    }

    restoreAttributes(this.#summaryElements);

    for (const panel of this.#panelElements) {
      const { style } = panel;
      style.removeProperty('--disclosure-panel-height');
      style.removeProperty('--disclosure-panel-width');
      style.cssText || panel.removeAttribute('style');
    }

    this.#detailsElements.length = 0;
    this.#summaryElements.length = 0;
    this.#panelElements.length = 0;
    this.#element.removeAttribute('data-disclosure-initialized');
  }

  open(details: HTMLDetailsElement): void {
    this.#toggle(details, true);
  }

  #initialize(): void {
    saveAttributes(this.#summaryElements, 'aria-disabled');
    this.#controller = new AbortController();
    const { signal } = this.#controller;

    this.#detailsElements.forEach((details, i) => {
      const onMutate = () => {
        if (details.open && this.#bindings.get(details)?.panel.hasAttribute('data-ending-style')) {
          return;
        }

        const isOpen = details.open;
        details.toggleAttribute('data-closed', !isOpen);
        details.toggleAttribute('data-open', isOpen);
      };

      const observer = new MutationObserver(onMutate);
      observer.observe(details, { attributeFilter: ['open'] });
      this.#observers.push(observer);
      onMutate();
      const summary = this.#summaryElements[i];

      if (!summary) {
        return;
      }

      summary.tabIndex < 0 && summary.setAttribute('aria-disabled', 'true');
      summary.addEventListener('click', this.#onSummaryClick, { signal });
    });

    this.#element.setAttribute('data-disclosure-initialized', '');
  }

  #onSummaryClick = (event: MouseEvent): void => {
    event.preventDefault();
    const summary = event.currentTarget;

    if (!(summary instanceof HTMLElement)) {
      return;
    }

    const { details } = this.#bindings.get(summary) ?? {};
    details && this.#toggle(details, !details.hasAttribute('data-open'));
  };

  #onPanelAnimationsEnd(panel: HTMLElement): void {
    const { details } = this.#bindings.get(panel) ?? {};

    if (!details) {
      return;
    }

    if (!details.hasAttribute('data-open')) {
      panel.removeAttribute('data-ending-style');
      details.open = false;
      const name = this.#bindings.get(details)?.name;
      if (name) {
        details.name = name;
      }
    }

    panel.style.setProperty('--disclosure-panel-height', 'auto');
    panel.style.setProperty('--disclosure-panel-width', 'auto');
  }

  #toggle(details: HTMLDetailsElement, shouldOpen: boolean, isProgrammatic = false): void {
    if (this.#isDestroyed) {
      return;
    }

    if (!(details instanceof HTMLDetailsElement) || !this.#bindings.has(details)) {
      console.warn('Invalid <details> element');
      return;
    }

    if (details.hasAttribute('data-open') === shouldOpen) {
      return;
    }

    if (
      !shouldOpen &&
      !isProgrammatic &&
      !this.#settings.collapsible &&
      this.#detailsElements.filter((v) => v.hasAttribute('data-open')).length <= 1
    ) {
      return;
    }

    const name = this.#bindings.get(details)?.name;

    if (name && shouldOpen) {
      const current = this.#detailsElements.find(
        (v) => this.#bindings.get(v)?.name === name && v.hasAttribute('data-open'),
      );
      current && this.#toggle(current, false, true);

      if (details.name !== name) {
        details.name = name;
      }
    } else if (name) {
      details.removeAttribute('name');
    }

    const { panel } = this.#bindings.get(details) ?? {};

    if (!panel) {
      return;
    }

    details.toggleAttribute('data-closed', !shouldOpen);
    details.toggleAttribute('data-open', shouldOpen);
    const isClosing = panel.hasAttribute('data-ending-style');
    panel.toggleAttribute('data-ending-style', !shouldOpen);

    const setSize = (isOpen: boolean) => {
      panel.style.setProperty('--disclosure-panel-height', `${isOpen ? panel.scrollHeight : 0}px`);
      panel.style.setProperty('--disclosure-panel-width', `${isOpen ? panel.scrollWidth : 0}px`);
    };

    if (shouldOpen && !isClosing) {
      details.open = true;
      panel.setAttribute('data-starting-style', '');
      const { style } = panel;
      const property = style.transitionProperty;
      const priority = style.getPropertyPriority('transition-property');
      style.setProperty('transition-property', 'none', 'important');
      setSize(false);
      void panel.offsetHeight; // Force reflow
      style.setProperty('transition-property', property, priority);
      panel.removeAttribute('data-starting-style');
    } else if (!shouldOpen) {
      setSize(true);
      void panel.offsetHeight; // Force reflow
    }

    setSize(shouldOpen);
    onAnimationsEnd(panel, this.#onPanelAnimationsEnd.bind(this), this.#controller?.signal);
  }
}

export type { Options as DisclosureOptions };

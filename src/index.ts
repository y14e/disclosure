import { onAnimationsEnd } from '@y14e/animation';
import { restoreAttributes, saveAttributes } from '@y14e/attribute-utils';
import { createRovingTabIndex } from '@y14e/roving-tabindex';
import { defaults } from './defaults';
import { resolveOptions } from './options';
import type { Binding, DisclosureOptions as Options } from './types';

export class Disclosure {
  static defaults: Partial<Options> = {};

  #element!: HTMLElement;
  #settings!: Options;
  #detailsElements!: HTMLDetailsElement[];
  #summaryElements!: HTMLElement[];
  #contentElements!: HTMLElement[];
  #bindings = new WeakMap<HTMLElement, Binding>();
  #controller: AbortController | null = null;
  #observers: MutationObserver[] = [];
  #cleanupRovingTabIndex: (() => void) | null = null;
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

    this.#contentElements = [
      ...this.#element.querySelectorAll<HTMLElement>(`summary${NOT_NESTED} + *`),
    ];

    if (!this.#contentElements.length) {
      console.warn('Missing content elements');
      return;
    }

    this.#detailsElements.forEach((details, i) => {
      const summary = this.#summaryElements[i];
      const content = this.#contentElements[i];

      if (!summary || !content) {
        return;
      }

      const binding = { content, details, summary };

      for (const element of [details, summary, content]) {
        this.#bindings.set(element, binding);
      }
    });

    this.#initialize();
  }

  close(details: HTMLDetailsElement): void {
    if (this.#isDestroyed) {
      return;
    }

    if (!this.#isValidDetails(details)) {
      console.warn('Invalid <details> element');
      return;
    }

    this.#toggle(details, false);
  }

  destroy(): void {
    if (this.#isDestroyed) {
      return;
    }

    this.#isDestroyed = true;
    this.#controller?.abort();
    this.#controller = null;
    this.#observers.map((v) => v.disconnect()).length = 0;
    this.#cleanupRovingTabIndex?.();
    this.#cleanupRovingTabIndex = null;

    for (const content of this.#contentElements) {
      this.#onContentAnimationsEnd(content);
    }

    for (const details of this.#detailsElements) {
      for (const name of ['name', 'open'] as const) {
        details.removeAttribute(`data-${name}`);
      }
    }

    restoreAttributes(this.#summaryElements);

    for (const content of this.#contentElements) {
      const { style } = content;

      for (const prop of ['width', 'height'] as const) {
        style.removeProperty(`--disclosure-content-${prop}`);
      }

      style.cssText || content.removeAttribute('style');
    }

    this.#detailsElements.length = 0;
    this.#summaryElements.length = 0;
    this.#contentElements.length = 0;
    this.#element.removeAttribute('data-disclosure-initialized');
  }

  open(details: HTMLDetailsElement): void {
    if (this.#isDestroyed) {
      return;
    }

    if (!this.#isValidDetails(details)) {
      console.warn('Invalid <details> element');
      return;
    }

    this.#toggle(details, true);
  }

  #initialize(): void {
    saveAttributes(this.#summaryElements, 'aria-disabled');
    this.#controller = new AbortController();
    const { signal } = this.#controller;

    this.#detailsElements.forEach((details, i) => {
      const name = details.getAttribute('name');
      name && details.setAttribute('data-name', name);

      function onMutate(): void {
        details.toggleAttribute('data-open', details.open);
      }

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

    this.#cleanupRovingTabIndex = createRovingTabIndex(this.#element, {
      direction: 'vertical',
      navigationOnly: true,
      selector: 'summary:not(:scope summary + * *)',
      wrap: true,
    });
    this.#element.setAttribute('data-disclosure-initialized', '');
  }

  #onSummaryClick = (event: MouseEvent): void => {
    event.preventDefault();
    const summary = event.currentTarget;

    if (!(summary instanceof HTMLElement)) {
      return;
    }

    const details = this.#bindings.get(summary)?.details;
    details && this.#toggle(details, !details.hasAttribute('data-open'));
  };

  #onContentAnimationsEnd(content: HTMLElement): void {
    const details = this.#bindings.get(content)?.details;

    if (!details) {
      return;
    }

    const name = details.getAttribute('data-name');
    name && details.setAttribute('name', name);
    const isOpen = details.hasAttribute('data-open');
    details.open = isOpen;
    const value = isOpen ? 'auto' : '0px';

    for (const prop of ['width', 'height'] as const) {
      content.style.setProperty(`--disclosure-content-${prop}`, value);
    }
  }

  #toggle(details: HTMLDetailsElement, shouldOpen: boolean, isProgrammatic = false): void {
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

    const name = details.getAttribute('data-name');

    if (name && shouldOpen) {
      details.removeAttribute('name');
      const current = this.#detailsElements.find(
        (v) => v.getAttribute('data-name') === name && v.hasAttribute('data-open'),
      );
      current && this.#toggle(current, false, true);
    }

    details.toggleAttribute('data-open', shouldOpen);

    if (shouldOpen) {
      details.open = true;
    }

    const props = ['width', 'height'] as const;
    const binding = this.#bindings.get(details);

    if (!binding) {
      return;
    }

    const { content } = binding;
    const { style } = content;
    const prefix = '--disclosure-content-';
    const sizes = { height: content.scrollHeight, width: content.scrollWidth };

    for (const prop of props) {
      style.setProperty(`${prefix}${prop}`, `${shouldOpen ? 0 : sizes[prop]}px`);
    }

    void content.offsetHeight; // Force reflow

    for (const prop of props) {
      style.setProperty(`${prefix}${prop}`, `${shouldOpen ? sizes[prop] : 0}px`);
    }

    onAnimationsEnd(content, this.#onContentAnimationsEnd.bind(this));
  }

  #isValidDetails(details: HTMLDetailsElement): boolean {
    return details instanceof HTMLDetailsElement && this.#bindings.has(details);
  }
}

export type { Options as DisclosureOptions };

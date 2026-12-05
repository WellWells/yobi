import { measureElement, observeElementRect } from '@tanstack/react-virtual';

export const observeRectKeepLast: typeof observeElementRect = (instance, cb) =>
  observeElementRect(instance, (rect) => {
    if (rect.height === 0) return;
    cb(rect);
  });

export const measureElementKeepLast: typeof measureElement = (element, entry, instance) => {
  const size = measureElement(element, entry, instance);
  if (size > 0) return size;
  const index = instance.indexFromElement(element);
  return instance.itemSizeCache.get(instance.options.getItemKey(index))
    ?? instance.options.estimateSize(index);
};

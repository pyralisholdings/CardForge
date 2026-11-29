"use client";

import { useRef } from 'react';
import type { ComponentProps, ChangeEvent } from 'react';
import { Image as ImageIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { CardAssetOption } from '@/features/pipeline/client/assets';
import type { PersonalLibraryItem, PersonalLibraryRole } from '@/features/personal-library/client';
import type { FreeformCardElement, TemplateFieldContract } from '@/domain/templates';
import { deriveImageFieldKey, getBoundImageFieldKey, isRenderableImageSource, resolveFreeformImageUrl } from '@/domain/rendering';
import { TemplateAssetLibraryPicker } from './TemplateAssetLibraryPicker';

interface ImageInspectorPanelProps {
  element: FreeformCardElement;
  canUseAsFixedPicture?: boolean;
  managedAdoption?: ComponentProps<typeof TemplateAssetLibraryPicker>['managedAdoption'];
  imageAssets: CardAssetOption[];
  personalItems: readonly PersonalLibraryItem[];
  fieldContracts?: TemplateFieldContract[];
  onUpdateFieldContract: (key: string, updates: Partial<TemplateFieldContract>) => void;
  onReconcileImageBinding: (previousSource?: string) => void;
  onUpdateImageSource: (updates: Partial<FreeformCardElement>) => void;
  onUpdateElement: (updates: Partial<FreeformCardElement>, trackHistory?: boolean) => void;
  onHandleFileUpload: (event: ChangeEvent<HTMLInputElement>, apply: (dataUri: string) => void) => void;
  onAddFromProvider: (role: PersonalLibraryRole) => Promise<void>;
  onMaterializePersonal: (item: PersonalLibraryItem) => Promise<CardAssetOption>;
}

export function ImageInspectorPanel({
  element,
  managedAdoption,
  canUseAsFixedPicture = false,
  imageAssets,
  personalItems,
  fieldContracts,
  onUpdateFieldContract,
  onReconcileImageBinding,
  onUpdateImageSource,
  onUpdateElement,
  onHandleFileUpload,
  onAddFromProvider,
  onMaterializePersonal,
}: ImageInspectorPanelProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const sourceAtFocus = useRef<string | undefined>(undefined);
  const sourceEditRecorded = useRef(false);
  const scoped = fieldContracts?.find((field) => field.type === 'image' && field.elementId === element.id);
  const fieldKey = scoped?.key ?? getBoundImageFieldKey(element) ?? deriveImageFieldKey(element);
  const inherited = fieldContracts?.find((field) => field.type === 'image' && !field.elementId && field.key === fieldKey);
  const source = element.imageSource || element.content || '';
  const fixedSourceAvailable = isRenderableImageSource(source) || Boolean(resolveFreeformImageUrl(element, {})) || isRenderableImageSource(scoped?.defaultValue ?? inherited?.defaultValue);
  const mode = scoped ? scoped.fixed ? 'fixed' : scoped.required ? 'required' : 'optional' : 'legacy';
  const applyAsset = (asset: CardAssetOption) => onUpdateImageSource({
    imageSource: asset.url,
    content: asset.url,
    imageObjectFit: asset.tileMode === 'contain' ? 'contain' : element.imageObjectFit || 'cover',
  });

  return (
    <>
      <div className="space-y-2 rounded-[6px] border border-[var(--cf-editor-border)] bg-[#0b0f15] p-2">
        <Label htmlFor="image-field-mode">Card image use</Label>
        <select id="image-field-mode" value={mode} className="w-full rounded-md border border-[var(--cf-editor-border)] bg-[#090d13] p-2 text-sm text-[var(--cf-text)]" onChange={(event) => {
          const next = event.target.value;
          if (next === 'legacy') return;
          onUpdateFieldContract(fieldKey, { ...(scoped ? {} : inherited), elementId: element.id, type: 'image', fixed: next === 'fixed', required: next === 'required' });
        }}>
          <option value="legacy" disabled>Existing behavior</option>
          <option value="fixed" disabled={!fixedSourceAvailable}>Fixed</option>
          <option value="required">Editable Required</option>
          <option value="optional">Editable Optional</option>
        </select>
        {!fixedSourceAvailable && <p className="text-xs text-[var(--cf-text-muted)]">Choose a picture source before making this image fixed.</p>}
        <p className="text-xs text-[var(--cf-text-muted)]">Layer lock controls the layout. This choice controls card content.</p>
      </div>
      <div className="space-y-2 rounded-[6px] border border-[var(--cf-editor-border)] bg-[#0b0f15] p-2">
        <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Picture source</Label>
        <div>
          <Label htmlFor="element-image-source" className="text-xs">Picture URL, card field, or uploaded file</Label>
          <div className="flex gap-2">
            <Input
              id="element-image-source"
              className="h-8 rounded-[4px] border-[#2d3340] bg-[#0d1117] text-xs text-[#d8d1c4]"
              value={element.imageSource || element.content || ''}
              onChange={(event) => {
                onUpdateElement({ imageSource: event.target.value, content: event.target.value }, !sourceEditRecorded.current);
                sourceEditRecorded.current = true;
              }}
              onFocus={() => { sourceAtFocus.current = source; sourceEditRecorded.current = false; }}
              onBlur={() => { onReconcileImageBinding(sourceAtFocus.current); sourceAtFocus.current = undefined; }}
            />
            <Button type="button" variant="outline" size="icon" onClick={() => imageInputRef.current?.click()} aria-label="Upload picture source">
              <ImageIcon className="h-4 w-4" />
            </Button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => onHandleFileUpload(event, (dataUri) => onUpdateImageSource({ imageSource: dataUri, content: dataUri }))}
            />
          </div>
        </div>
        {canUseAsFixedPicture && <Button type="button" variant="outline" onClick={() => onUpdateElement({ imageSource: '', content: '' })}>
          Use as fixed picture
        </Button>}
        <div className="space-y-2">
          <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Pictures</Label>
          <TemplateAssetLibraryPicker
            managedAdoption={managedAdoption}
            assets={imageAssets}
            kind="image"
            label="a picture"
            personalItems={personalItems}
            personalRoles={['artwork', 'reference', 'frame']}
            providerRole="artwork"
            target={{ kind: 'template-element', ids: [element.id] }}
            onAddFromProvider={onAddFromProvider}
            onApply={applyAsset}
            onMaterializePersonal={onMaterializePersonal}
          />
        </div>
      </div>
      <div>
        <Label htmlFor="element-fit">Picture fit</Label>
        <Select value={element.imageObjectFit || 'cover'} onValueChange={(value) => onUpdateElement({ imageObjectFit: value as FreeformCardElement['imageObjectFit'] })}>
          <SelectTrigger id="element-fit"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="cover">Cover</SelectItem>
            <SelectItem value="contain">Contain</SelectItem>
            <SelectItem value="fill">Fill</SelectItem>
            <SelectItem value="none">None</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <ImageNumberField id="element-position-x" label="Position X" value={element.imageObjectPositionX || ''} placeholder="center / 50%" onChange={(value) => onUpdateElement({ imageObjectPositionX: value })} />
        <ImageNumberField id="element-position-y" label="Position Y" value={element.imageObjectPositionY || ''} placeholder="center / 50%" onChange={(value) => onUpdateElement({ imageObjectPositionY: value })} />
        <ImageNumberField id="element-image-scale" label="Picture scale" type="number" step="0.05" value={element.imageScale === undefined ? '' : String(element.imageScale)} placeholder="1" onChange={(value) => onUpdateElement({ imageScale: value ? Number(value) : undefined })} />
        <ImageNumberField id="element-image-rotation" label="Picture rotation" type="number" value={element.imageRotation === undefined ? '' : String(element.imageRotation)} placeholder="0" onChange={(value) => onUpdateElement({ imageRotation: value ? Number(value) : undefined })} />
        <ImageNumberField id="element-image-offset-x" label="Picture offset X" type="number" value={element.imageOffsetX === undefined ? '' : String(element.imageOffsetX)} placeholder="0" onChange={(value) => onUpdateElement({ imageOffsetX: value ? Number(value) : undefined })} />
        <ImageNumberField id="element-image-offset-y" label="Picture offset Y" type="number" value={element.imageOffsetY === undefined ? '' : String(element.imageOffsetY)} placeholder="0" onChange={(value) => onUpdateElement({ imageOffsetY: value ? Number(value) : undefined })} />
      </div>
    </>
  );
}

function ImageNumberField({
  id,
  label,
  value,
  placeholder,
  onChange,
  type = 'text',
  step,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  type?: 'text' | 'number';
  step?: string;
}) {
  return (
    <div>
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input
        id={id}
        type={type}
        step={step}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

// Apply adaptation after the quality cap, so every step changes the actual
// render targets even when a Retina canvas already exceeds the pixel budget.
export function renderTargetSize(width, height, dpr, qualityScale, dynamicScale, pixelBudget) {
  let scale=qualityScale;
  const basePixels=width*height*dpr*dpr*scale*scale;
  if(basePixels>pixelBudget) scale*=Math.sqrt(pixelBudget/basePixels);
  scale*=dynamicScale;
  return [Math.max(16,Math.round(width*dpr*scale)),Math.max(16,Math.round(height*dpr*scale))];
}

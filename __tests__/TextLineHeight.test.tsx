import React from 'react';
import { StyleSheet, Text as RNText } from 'react-native';
import Renderer, { act } from 'react-test-renderer';
import { Text } from '../src/components/Text';
import { ThemeProvider } from '../src/theme/ThemeContext';

describe('共用文字行高', () => {
  it('覆盖为大号标题时不会沿用正文的过矮行高', async () => {
    let tree!: Renderer.ReactTestRenderer;
    await act(() => {
      tree = Renderer.create(
        <ThemeProvider>
          <Text style={{ fontSize: 27, fontWeight: '700' }}>阅读手记</Text>
        </ThemeProvider>,
      );
    });
    const style = StyleSheet.flatten(tree.root.findByType(RNText).props.style);
    expect(style.fontSize).toBe(27);
    expect(style.lineHeight).toBeGreaterThanOrEqual(36);
    await act(() => tree.unmount());
  });

  it('明确给出足够行高时保持页面排版值', async () => {
    let tree!: Renderer.ReactTestRenderer;
    await act(() => {
      tree = Renderer.create(
        <ThemeProvider>
          <Text style={{ fontSize: 27, lineHeight: 38 }}>阅读手记</Text>
        </ThemeProvider>,
      );
    });
    const style = StyleSheet.flatten(tree.root.findByType(RNText).props.style);
    expect(style.lineHeight).toBe(38);
    await act(() => tree.unmount());
  });
});

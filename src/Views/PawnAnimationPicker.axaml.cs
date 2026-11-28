using System.Collections.Generic;
using System.Globalization;
using Avalonia.Controls;
using Avalonia.Input;
using Avalonia.Interactivity;
using L2Toolkit.Data;
using L2Toolkit.Localization;

namespace L2Toolkit.Views;

internal sealed record PawnChoice(int Family, string Id, string Name);

internal partial class PawnAnimationPicker : Window
{
    private readonly SortedSet<int> _selected = new();
    private readonly List<PawnChoice> _all = new();
    private bool _syncing;

    public PawnAnimationPicker() => InitializeComponent();

    public PawnAnimationPicker(IReadOnlySet<int> excluded) : this()
    {
        for (int family = 0; family < PawnAnimations.Count; family = PawnAnimations.Last(family) + 1)
        {
            if (excluded.Contains(family)) continue;
            int last = PawnAnimations.Last(family);
            string id = last == family
                ? family.ToString(CultureInfo.InvariantCulture)
                : string.Create(CultureInfo.InvariantCulture, $"{family}–{last}");
            _all.Add(new PawnChoice(family, id, PawnAnimations.FamilyName(family)));
        }
        Choices.SelectionChanged += OnSelectionChanged;
        Search.TextChanged += (_, _) => Filter();
        Search.KeyDown += (_, e) =>
        {
            if (e.Key == Key.Enter && _selected.Count > 0) Close(_selected);
        };
        Opened += (_, _) => Search.Focus();
        Filter();
        UpdateFooter();
    }

    private void Filter()
    {
        string query = Search.Text?.Trim() ?? "";
        var matches = new List<PawnChoice>();
        foreach (var choice in _all)
            if (PawnAnimations.Matches(choice.Family, query)) matches.Add(choice);

        _syncing = true;
        Choices.ItemsSource = matches;
        for (int i = 0; i < matches.Count; i++)
            if (_selected.Contains(matches[i].Family)) Choices.Selection.Select(i);
        _syncing = false;
        Empty.IsVisible = matches.Count == 0;
    }

    private void OnSelectionChanged(object? sender, SelectionChangedEventArgs e)
    {
        if (_syncing) return;
        foreach (var item in e.RemovedItems)
            if (item is PawnChoice choice) _selected.Remove(choice.Family);
        foreach (var item in e.AddedItems)
            if (item is PawnChoice choice) _selected.Add(choice.Family);
        UpdateFooter();
    }

    private void UpdateFooter()
    {
        LiveText.Set(Counter, () => Loc.PawnData.PickerSelectedLabel(_selected.Count));
        ClearButton.IsVisible = AddButton.IsEnabled = _selected.Count > 0;
        CounterBadge.Classes.Set("active", _selected.Count > 0);
    }

    private void Clear(object? sender, RoutedEventArgs e)
    {
        Choices.Selection.Clear();
        _selected.Clear();
        UpdateFooter();
    }

    private void Apply(object? sender, RoutedEventArgs e) => Close(_selected);
    private void Cancel(object? sender, RoutedEventArgs e) => Close();

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.Key == Key.Escape) Close();
    }
}

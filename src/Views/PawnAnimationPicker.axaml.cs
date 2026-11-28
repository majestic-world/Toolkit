using System.Collections.Generic;
using Avalonia.Controls;
using Avalonia.Controls.Templates;
using Avalonia.Input;
using Avalonia.Interactivity;
using L2Toolkit.Data;

namespace L2Toolkit.Views;

internal partial class PawnAnimationPicker : Window
{
    private readonly SortedSet<int> _selected = new();

    public PawnAnimationPicker() => InitializeComponent();

    public PawnAnimationPicker(IReadOnlySet<int> excluded) : this()
    {
        Choices.ItemTemplate = new FuncDataTemplate<int>((family, _) =>
        {
            var check = new CheckBox { Content = PawnAnimations.OptionLabel(family), IsChecked = _selected.Contains(family) };
            check.IsCheckedChanged += (_, _) =>
            {
                if (check.IsChecked == true) _selected.Add(family);
                else _selected.Remove(family);
            };
            return check;
        });
        void Filter()
        {
            string query = Search.Text?.Trim() ?? "";
            var matches = new List<int>();
            for (int id = 0; id < PawnAnimations.Count; id = PawnAnimations.Last(id) + 1)
                if (!excluded.Contains(id) && PawnAnimations.Matches(id, query)) matches.Add(id);
            Choices.ItemsSource = matches;
        }
        Filter();
        Search.TextChanged += (_, _) => Filter();
        Opened += (_, _) => Search.Focus();
    }

    private void Apply(object? sender, RoutedEventArgs e) => Close(_selected);
    private void Cancel(object? sender, RoutedEventArgs e) => Close();

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.Key == Key.Escape) Close();
    }
}

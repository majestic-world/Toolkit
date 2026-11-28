using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Templates;
using Avalonia.Interactivity;
using Avalonia.Threading;
using L2Toolkit.Data;
using L2Toolkit.Localization;
using L2Toolkit.Parsing;

namespace L2Toolkit.Views
{
    public partial class PawnDataControl : UserControl
    {
        private readonly DispatcherTimer _dispatcherTimer = new();

        private PawnAnimationLine _line = new();
        private readonly SortedDictionary<int, TextBox> _fields = new();
        private readonly Dictionary<int, StackPanel> _groups = new();
        private readonly SortedSet<int> _pending = new();

        public PawnDataControl()
        {
            InitializeComponent();
            _dispatcherTimer.Interval = TimeSpan.FromSeconds(3);
            _dispatcherTimer.Tick += (s, e) =>
            {
                CopiadoTextBlock.IsVisible = false;
                _dispatcherTimer.Stop();
            };
            GenerateButton.Click += Generate;
            PawnNameTextBox.TextChanged += (_, _) => InvalidateOutput();
            Search.TextChanged += (_, _) => Filter();
            Choices.ItemTemplate = new FuncDataTemplate<int>((family, _) =>
            {
                var check = new CheckBox { Content = PawnAnimations.OptionLabel(family), IsChecked = _pending.Contains(family) };
                check.IsCheckedChanged += (_, _) =>
                {
                    if (check.IsChecked == true) _pending.Add(family);
                    else _pending.Remove(family);
                };
                return check;
            });
            CopiarButton.IsEnabled = false;
            CopiarButton.Click += CopiarButton_Click;
        }

        private async void CopiarButton_Click(object? sender, RoutedEventArgs e)
        {
            if (string.IsNullOrEmpty(OutputTextBox.Text))
                return;

            var topLevel = TopLevel.GetTopLevel(this);
            await topLevel!.Clipboard!.SetTextAsync(OutputTextBox.Text);
            CopiadoTextBlock.IsVisible = true;
            _dispatcherTimer.Stop();
            _dispatcherTimer.Start();
        }

        private void InvalidateOutput()
        {
            OutputTextBox.Text = null;
            CopiarButton.IsEnabled = false;
            CopiadoTextBlock.IsVisible = false;
            LiveText.Clear(ErrorText);
            ErrorText.Text = null;
        }

        private void OpenPicker(object? sender, RoutedEventArgs e)
        {
            ClosePanels(sender, e);
            Picker.IsVisible = true;
            Search.Text = null;
            Filter();
            Search.Focus();
        }

        private void Filter()
        {
            if (!Picker.IsVisible) return;
            string query = Search.Text?.Trim() ?? "";
            var matches = new List<int>();
            for (int id = 0; id < PawnAnimations.Count; id = PawnAnimations.Last(id) + 1)
                if (!_groups.ContainsKey(id) && PawnAnimations.Matches(id, query)) matches.Add(id);
            Choices.ItemsSource = matches;
        }

        private void ApplyChoices(object? sender, RoutedEventArgs e)
        {
            foreach (int family in _pending)
                for (int id = family; id <= PawnAnimations.Last(family); id++)
                    AddField(id, "");
            if (_pending.Count > 0) InvalidateOutput();
            ClosePanels(sender, e);
        }

        private void ClosePanels(object? sender, RoutedEventArgs e)
        {
            Picker.IsVisible = ImportPanel.IsVisible = ImportError.IsVisible = false;
            Choices.ItemsSource = null;
            _pending.Clear();
            SourceLine.Text = null;
        }

        private void OpenImport(object? sender, RoutedEventArgs e)
        {
            ClosePanels(sender, e);
            ImportPanel.IsVisible = true;
            SourceLine.Focus();
        }

        private void ApplyImport(object? sender, RoutedEventArgs e)
        {
            if (!PawnAnimationLine.TryParse(SourceLine.Text ?? "", out var parsed))
            {
                ImportError.IsVisible = true;
                return;
            }
            _line = parsed;
            _fields.Clear();
            _groups.Clear();
            Fields.Children.Clear();
            EditHint.IsVisible = false;
            PawnNameTextBox.Text = parsed.Name;
            foreach (var (id, slots) in parsed.Entries)
                AddField(id, string.Join('\n', slots.Select(pair => FormattableString.Invariant($"{pair.Key}={pair.Value}"))));
            InvalidateOutput();
            ClosePanels(sender, e);
        }

        private void AddField(int id, string value)
        {
            int family = PawnAnimations.Family(id);
            if (!_groups.TryGetValue(family, out var group))
            {
                group = new StackPanel { Spacing = 4 };
                _groups.Add(family, group);
                Fields.Children.Add(group);
                var heading = new DockPanel();
                var remove = new Button { [!ContentControl.ContentProperty] = AppLanguage.Bind(LocKey.PawnData.RemoveButton) };
                DockPanel.SetDock(remove, Dock.Right);
                remove.Click += (_, _) => RemoveFamily(family);
                heading.Children.Add(remove);
                heading.Children.Add(new TextBlock { Text = PawnAnimations.OptionLabel(family) });
                group.Children.Add(heading);
            }
            if (PawnAnimations.Last(family) != family)
                group.Children.Add(new TextBlock { Text = PawnAnimations.Label(id) });
            var field = new TextBox { AcceptsReturn = true, MaxHeight = 100, Text = value, Watermark = "0=…" };
            field.Classes.Add("FormField");
            field.TextChanged += (_, _) => InvalidateOutput();
            _fields.Add(id, field);
            group.Children.Add(field);
            EditHint.IsVisible = true;
        }

        private void RemoveFamily(int family)
        {
            Fields.Children.Remove(_groups[family]);
            _groups.Remove(family);
            for (int id = family; id <= PawnAnimations.Last(family); id++) _fields.Remove(id);
            EditHint.IsVisible = _fields.Count != 0;
            InvalidateOutput();
            Filter();
        }

        private void Generate(object? sender, RoutedEventArgs e)
        {
            InvalidateOutput();
            var name = PawnNameTextBox.Text ?? "";
            if (!PawnAnimationLine.ValidName(name))
            {
                LiveText.Set(ErrorText, () => Loc.PawnData.NameError);
                return;
            }
            _line.Entries.Clear();
            List<string>? missing = null;
            foreach (var (id, input) in _fields)
            {
                var slots = new SortedDictionary<int, string>();
                foreach (var row in (input.Text ?? "").AsSpan().EnumerateLines())
                {
                    if (row.IsWhiteSpace()) continue;
                    int separator = row.IndexOf('=');
                    if (separator <= 0 || !int.TryParse(row[..separator].Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out int slot)
                        || !PawnAnimationLine.ValidName(row[(separator + 1)..]) || !slots.TryAdd(slot, row[(separator + 1)..].ToString()))
                    {
                        LiveText.Set(ErrorText, () => Loc.PawnData.VariantError(PawnAnimations.Label(id)));
                        return;
                    }
                }
                if (slots.Count != 0) _line.Entries.Add(id, slots);
                else if (PawnAnimations.Family(id) != PawnAnimations.Last(PawnAnimations.Family(id)))
                    (missing ??= new()).Add(PawnAnimations.Label(id));
            }
            if (missing != null)
            {
                string members = string.Join(", ", missing);
                LiveText.Set(ErrorText, () => Loc.PawnData.MissingError(members));
                return;
            }
            _line.Name = name;
            OutputTextBox.Text = _line.Serialize();
            CopiarButton.IsEnabled = true;
        }
    }
}

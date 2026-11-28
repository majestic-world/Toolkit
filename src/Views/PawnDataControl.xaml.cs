using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Avalonia;
using Avalonia.Controls;
using Avalonia.Controls.Primitives;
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
        private readonly Dictionary<int, (StackPanel Section, UniformGrid Inputs)> _groups = new();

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
            CopiarButton.IsEnabled = false;
            CopiarButton.Click += CopiarButton_Click;

            AddDefaultFields();
        }

        private void AddDefaultFields()
        {
            // The common NPC preset uses the first ten special attacks, not the full family.
            ReadOnlySpan<int> defaults = [1, 2, 8, 9, 20, 21, 22, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 60, 62, 92];
            foreach (int id in defaults) AddField(id, "");
        }

        private void ResetEditor(object? sender, RoutedEventArgs e)
        {
            ReplaceLine(new PawnAnimationLine());
            AddDefaultFields();
            CloseImport(sender, e);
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

        private async void OpenPicker(object? sender, RoutedEventArgs e)
        {
            if (TopLevel.GetTopLevel(this) is not Window owner) return;
            var picker = new PawnAnimationPicker(_groups.Keys.ToHashSet());
            var selected = await picker.ShowDialog<SortedSet<int>?>(owner);
            if (selected is not { Count: > 0 }) return;
            foreach (int family in selected)
                for (int id = family; id <= PawnAnimations.Last(family); id++)
                    AddField(id, "");
            InvalidateOutput();
        }

        private void CloseImport(object? sender, RoutedEventArgs e)
        {
            ImportPanel.IsVisible = ImportError.IsVisible = false;
            SourceLine.Text = null;
        }

        private void OpenImport(object? sender, RoutedEventArgs e)
        {
            CloseImport(sender, e);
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
            ReplaceLine(parsed);
            foreach (var (id, slots) in parsed.Entries)
                AddField(id, string.Join('\n', slots.Select(pair => FormattableString.Invariant($"{pair.Key}={pair.Value}"))));
            CloseImport(sender, e);
        }

        private void ReplaceLine(PawnAnimationLine line)
        {
            _line = line;
            _fields.Clear();
            _groups.Clear();
            Fields.Children.Clear();
            PawnNameTextBox.Text = line.Name;
            _dispatcherTimer.Stop();
            InvalidateOutput();
        }

        private void AddField(int id, string value)
        {
            int family = PawnAnimations.Family(id);
            bool grouped = PawnAnimations.Last(family) != family;
            if (!_groups.TryGetValue(family, out var group))
            {
                var section = new StackPanel { Spacing = 4 };
                var inputs = new UniformGrid { Columns = 1 };
                if (grouped)
                    inputs.SizeChanged += (_, args) =>
                        inputs.Columns = Math.Clamp((int)(args.NewSize.Width / 210), 1, 3);
                group = (section, inputs);
                _groups.Add(family, group);
                Fields.Children.Add(section);
                var title = new TextBlock { Text = PawnAnimations.OptionLabel(family) };
                if (grouped)
                {
                    var header = new Grid { ColumnDefinitions = new ColumnDefinitions("Auto,*,Auto"), Margin = new Thickness(0, 8, 8, 6) };
                    title.FontWeight = Avalonia.Media.FontWeight.SemiBold;
                    title.VerticalAlignment = Avalonia.Layout.VerticalAlignment.Center;
                    var rule = new Border { Classes = { "familyRule" } };
                    var remove = CreateRemoveButton(family);
                    remove.Height = 28;
                    Grid.SetColumn(rule, 1);
                    Grid.SetColumn(remove, 2);
                    header.Children.Add(title);
                    header.Children.Add(rule);
                    header.Children.Add(remove);
                    section.Children.Add(header);
                }
                else section.Children.Add(title);
                section.Children.Add(inputs);
            }
            var cell = new StackPanel { Spacing = 4, Margin = new Thickness(0, 0, 8, grouped ? 14 : 4) };
            if (grouped)
                cell.Children.Add(new TextBlock { Text = PawnAnimations.Label(id) });
            var field = new TextBox { AcceptsReturn = true, Text = value };
            field.Classes.Add("FormField");
            field.TextChanged += (_, _) => InvalidateOutput();
            _fields.Add(id, field);
            if (!grouped)
            {
                var row = new Grid { ColumnDefinitions = new ColumnDefinitions("*,Auto") };
                var remove = CreateRemoveButton(family);
                Grid.SetColumn(remove, 1);
                row.Children.Add(field);
                row.Children.Add(remove);
                void UpdateButtonLayout()
                {
                    bool multiline = field.Text.AsSpan().IndexOfAny('\r', '\n') >= 0;
                    Grid.SetColumnSpan(field, multiline ? 2 : 1);
                    field.CornerRadius = multiline ? new CornerRadius(4) : new CornerRadius(4, 0, 0, 4);
                    remove.CornerRadius = multiline ? new CornerRadius(4) : new CornerRadius(0, 4, 4, 0);
                    remove.Height = multiline ? 26 : 34;
                    remove.Margin = multiline ? new Thickness(0, 6, 6, 0) : default;
                    field.Padding = new Thickness(10, 7, multiline ? remove.Bounds.Width + 16 : 10, 7);
                }
                field.TextChanged += (_, _) => UpdateButtonLayout();
                remove.SizeChanged += (_, _) => UpdateButtonLayout();
                UpdateButtonLayout();
                cell.Children.Add(row);
            }
            else cell.Children.Add(field);
            group.Inputs.Children.Add(cell);
        }

        private Button CreateRemoveButton(int family)
        {
            var button = new Button
            {
                [!ContentControl.ContentProperty] = AppLanguage.Bind(LocKey.PawnData.RemoveButton),
                Width = double.NaN,
                Height = 34,
                Padding = new Thickness(10, 0),
                VerticalAlignment = Avalonia.Layout.VerticalAlignment.Top
            };
            button.Click += (_, _) => RemoveFamily(family);
            return button;
        }

        private void RemoveFamily(int family)
        {
            Fields.Children.Remove(_groups[family].Section);
            _groups.Remove(family);
            for (int id = family; id <= PawnAnimations.Last(family); id++) _fields.Remove(id);
            InvalidateOutput();
        }

        private static bool TryReadVariants(ReadOnlySpan<char> text, SortedDictionary<int, string> slots)
        {
            if (!text.Contains('='))
            {
                foreach (var range in text.SplitAny(";\r\n"))
                {
                    var sequence = text[range].Trim();
                    if (sequence.IsEmpty) continue;
                    if (!PawnAnimationLine.ValidName(sequence)) return false;
                    slots.Add(slots.Count, sequence.ToString());
                }
                return true;
            }

            foreach (var row in text.EnumerateLines())
            {
                if (row.IsWhiteSpace()) continue;
                int separator = row.IndexOf('=');
                if (separator <= 0 || !int.TryParse(row[..separator].Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out int slot))
                    return false;
                var sequence = row[(separator + 1)..];
                if (!PawnAnimationLine.ValidName(sequence) || !slots.TryAdd(slot, sequence.ToString())) return false;
            }
            return true;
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
                if (!TryReadVariants(input.Text.AsSpan(), slots))
                {
                    LiveText.Set(ErrorText, () => Loc.PawnData.VariantError(PawnAnimations.Label(id)));
                    return;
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

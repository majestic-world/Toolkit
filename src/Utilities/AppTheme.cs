using Avalonia;
using Avalonia.Data;
using Avalonia.Markup.Xaml.MarkupExtensions;
using Avalonia.Styling;
using L2Toolkit.Settings;

namespace L2Toolkit.Utilities;

/// <summary>
/// App color theme: Dark (default), Light or Grafite; the choice persists in the settings file.
/// Colors live in Themes/Colors.axaml as Theme* brushes for every variant.
/// </summary>
public static class AppTheme
{
    private const string SettingKey = "app_theme";
    private const string DarkId = "dark";
    private const string LightId = "light";
    private const string GrafiteId = "grafite";

    /// <summary>Graphite palette of the Phoenix apps; Fluent controls fall back to their Dark resources.</summary>
    public static readonly ThemeVariant Grafite = new("Grafite", ThemeVariant.Dark);

    public static ThemeVariant Saved => FromId(AppDatabase.GetInstance().GetValue(SettingKey, DarkId));

    public static void ApplySaved() => Application.Current!.RequestedThemeVariant = Saved;

    public static void Set(ThemeVariant variant)
    {
        Application.Current!.RequestedThemeVariant = variant;
        AppDatabase.GetInstance().UpdateValue(SettingKey, Id(variant));
    }

    /// <summary>Stable id of a variant, as saved in the settings file and used as the selector item Tag.</summary>
    public static string Id(ThemeVariant variant) =>
        variant == ThemeVariant.Light ? LightId : variant == Grafite ? GrafiteId : DarkId;

    /// <summary>Variant for a saved id; a missing or unknown id is Dark.</summary>
    public static ThemeVariant FromId(string? id) => id switch
    {
        LightId => ThemeVariant.Light,
        GrafiteId => Grafite,
        _ => ThemeVariant.Dark
    };

    /// <summary>
    /// Binding to a Theme* brush that follows theme changes, for controls built in code:
    /// <c>new Border { [!Border.BackgroundProperty] = AppTheme.Brush("ThemeSurfaceCard") }</c>.
    /// </summary>
    public static IBinding Brush(string key) => new DynamicResourceExtension(key);
}

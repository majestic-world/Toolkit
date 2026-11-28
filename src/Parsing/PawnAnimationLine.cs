using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using L2Toolkit.Data;

namespace L2Toolkit.Parsing;

internal sealed class PawnAnimationLine
{
    public string Name { get; set; } = "";
    public string Integers { get; private set; } = "{}";
    public string Integers2 { get; private set; } = "{}";
    public string Rates { get; private set; } = "{}";
    public SortedDictionary<int, SortedDictionary<int, string>> Entries { get; } = new();

    public static bool ValidName(ReadOnlySpan<char> text) => !text.IsWhiteSpace() && text.IndexOfAny("[]\r\n") < 0;

    public static bool TryParse(string input, out PawnAnimationLine line)
    {
        line = new();
        var text = input.AsSpan().Trim();
        if (text.IndexOfAny('\r', '\n') >= 0 || !Take(ref text, "pawnanim_data_begin") || !Take(ref text, "name=") ||
            !Bracketed(ref text, out var name) || !Take(ref text, "texture_params={")) return false;
        var entries = line.Entries;
        if (!Take(ref text, "}"))
        {
            do
            {
                if (!Take(ref text, "{") || !Number(ref text, out int id) || id >= PawnAnimations.Count ||
                    !Number(ref text, out int slot) || !Bracketed(ref text, out var sequence) || !Take(ref text, "}")) return false;
                if (!entries.TryGetValue(id, out var slots)) entries.Add(id, slots = new());
                if (!slots.TryAdd(slot, sequence)) return false;
            } while (Take(ref text, ";"));
            if (!Take(ref text, "}")) return false;
        }
        if (!Take(ref text, "int_params=") || !Aux(ref text, false, out var ints) ||
            !Take(ref text, "int_params2=") || !Aux(ref text, false, out var ints2) ||
            !Take(ref text, "float_params=") || !Aux(ref text, true, out var rates) ||
            !Take(ref text, "pawnanim_data_end") || !text.IsEmpty) return false;
        line.Name = name;
        line.Integers = ints;
        line.Integers2 = ints2;
        line.Rates = rates;
        return true;
    }

    private static bool Take(ref ReadOnlySpan<char> text, string token)
    {
        var rest = text.TrimStart();
        if (!rest.StartsWith(token, StringComparison.Ordinal)) return false;
        text = rest[token.Length..];
        return true;
    }

    private static bool Number(ref ReadOnlySpan<char> text, out int number)
    {
        number = 0;
        int end = text.IndexOf(';');
        if (end < 0 || !int.TryParse(text[..end].Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out number)) return false;
        text = text[(end + 1)..];
        return true;
    }

    private static bool Bracketed(ref ReadOnlySpan<char> text, out string value)
    {
        value = "";
        if (!Take(ref text, "[")) return false;
        int end = text.IndexOf(']');
        if (end < 0 || !ValidName(text[..end])) return false;
        value = text[..end].ToString();
        text = text[(end + 1)..];
        return true;
    }

    private static bool Aux(ref ReadOnlySpan<char> text, bool floating, out string raw)
    {
        raw = "";
        var start = text.TrimStart();
        if (!Take(ref text, "{")) return false;
        if (!Take(ref text, "}"))
        {
            do
            {
                if (!Take(ref text, "{") || !Number(ref text, out _) || !Number(ref text, out _)) return false;
                int end = text.IndexOf('}');
                if (end < 0) return false;
                var value = text[..end].Trim();
                if (floating ? !double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out _) :
                    !int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out _)) return false;
                text = text[(end + 1)..];
            } while (Take(ref text, ";"));
            if (!Take(ref text, "}")) return false;
        }
        raw = start[..(start.Length - text.Length)].ToString();
        return true;
    }

    public string Serialize()
    {
        var result = new StringBuilder().Append("pawnanim_data_begin\tname=[").Append(Name).Append("]\ttexture_params={");
        bool first = true;
        foreach (var (id, slots) in Entries)
            foreach (var (slot, sequence) in slots)
            {
                if (!first) result.Append(';');
                result.Append(CultureInfo.InvariantCulture, $"{{{id};{slot};[{sequence}]}}");
                first = false;
            }
        return result.Append("}\tint_params=").Append(Integers).Append("\tint_params2=").Append(Integers2)
            .Append("\tfloat_params=").Append(Rates).Append("\tpawnanim_data_end").ToString();
    }
}

module Orphan where

import ClassMod (class C)
import TypeMod (T(..))

instance C T where
  c T = 1
